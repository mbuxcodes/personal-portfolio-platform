# Technical Decisions — Personal Portfolio Platform

## 1. Document Information

| Field | Value |
| --- | --- |
| **Title** | Technical Decisions — Personal Portfolio Platform |
| **Version** | 1.0.0 |
| **Status** | Draft — Pending Review |
| **Author** | Muhammad Bux |
| **Last Updated** | 2026-11-30 |
| **Current Phase** | Stage 2 — Design: Technical Decisions (final document of Stage 2) |
| **Depends On** | `PROBLEM_STATEMENT.md`, `VISION.md`, `SCOPE.md`, `FUNCTIONAL_REQUIREMENTS.md`, `USER_FLOWS.md`, `DATABASE_DESIGN.md`, `API_DESIGN.md`, `ARCHITECTURE_DESIGN.md` |

---

## 2. Introduction

### 2.1 Purpose

This document is the engineering decision log for Version 1. It records each significant technical choice, the situation that required it, the alternatives weighed, the option selected, and what that choice costs. It also settles the items that earlier documents explicitly deferred to this phase.

### 2.2 Why documenting decisions matters

- A choice without a recorded reason is easy to reverse by accident, and hard to defend when questioned.
- A solo developer has no teammate to ask later why something was done. The log is that teammate.
- Recording rejected alternatives prevents the same options from being re-argued without new information.
- For this project, the decision log is itself portfolio evidence of how technical judgment is exercised.

### 2.3 Relationship with previous documents

| Document | Relationship |
| --- | --- |
| `SCOPE.md` | Constraints (solo developer, limited time and budget, MERN, modern browsers) shape every decision |
| `FUNCTIONAL_REQUIREMENTS.md`, `USER_FLOWS.md` | Decisions must make required behavior achievable (validation, session, accessibility, SEO) |
| `DATABASE_DESIGN.md` | Decisions implement the data rules without changing them |
| `API_DESIGN.md` | The contract is fixed. Decisions here fill its open items (OI-1, OI-4) and, where needed, propose updates |
| `ARCHITECTURE_DESIGN.md` | Decisions realize the architecture decisions (ADR-01 to ADR-24) with specific tools and values |

The technology stack in the project brief is approved and is not reopened. Decisions TD-001 to TD-022 record *why* each approved technology fits this project, what it costs, and how it is to be used. Decisions TD-023 onward choose tools and values the approved stack leaves open.

### 2.3.1 Where earlier documents disagreed or deferred

`ARCHITECTURE_DESIGN.md` placed some items in "Technical Decisions" in one section and in "Delivery phase" in another (hosting, folder layout, testing tools). Section 14 explains how each was handled. In short: this document records requirements, principles, and values, and leaves vendor choice, concrete file layout, test tooling, and scripts to the Delivery and implementation phases.

### 2.4 A note on library choices and versions

This document names libraries where a choice is needed. These reflect the ecosystem as understood at the time of writing. Library names, maintenance status, and current major versions **must be verified before adoption** at the start of implementation. A choice here is a decision about the *kind* of tool and the *reasons* for it. If a named library has become unmaintained or has been superseded, the listed alternative or a successor is substituted, and this document is updated. No version numbers are fixed here. Versions are pinned at installation by lockfiles (TD-038).

### 2.5 Decision status values

| Status | Meaning |
| --- | --- |
| **Accepted** | Decided and binding for Version 1 |
| **Accepted, owner to confirm** | Decided as the default. Needs the owner's explicit confirmation (Section 14) |
| **Deferred** | Intentionally left to a later phase, with the reason stated |

---

## 3. Decision-Making Principles

| # | Principle | How It Is Applied |
| --- | --- | --- |
| DP-1 | **Maintainability over trends** | Choose tools a solo developer can keep working for years, not whatever is newest |
| DP-2 | **Simplicity over unnecessary complexity** | Prefer the smaller solution. Every added dependency or moving part needs a requirement behind it |
| DP-3 | **Production readiness** | A tool must be dependable in production: documented, stable, with predictable failure behavior |
| DP-4 | **Long-term support** | Prefer actively maintained projects with a clear upgrade path. Verify before adopting |
| DP-5 | **Community maturity** | Prefer widely used tools: problems are already solved and documented |
| DP-6 | **Developer productivity** | The solo developer's time is the scarcest resource. Prefer tools that remove work |
| DP-7 | **Learning value** | The project is also a learning vehicle (`SCOPE.md` Section 8). Learning value breaks ties but never overrides the above |
| DP-8 | **Security by default** | Prefer the option that is safe without extra effort |
| DP-9 | **Approved stack first** | Work within the approved stack. Change it only for a critical architectural reason, which has not occurred (Section 10.3) |
| DP-10 | **Fewer dependencies** | Do not add a package for trivial functionality. Each dependency is supply-chain exposure |
| DP-11 | **Reversible where possible** | Isolate choices behind boundaries (repositories, gateways, the data-access layer) so they can be replaced |
| DP-12 | **Respect approved documents** | A decision must not contradict an approved document. If one seems to, the conflict is explained and the earlier document is updated first |
| DP-13 | **Evidence over preference** | Reasons must relate to this project's requirements, not general taste |

---

## 4. Major Technical Decisions

### 4.1 Decision index

| ID | Decision | Status |
| --- | --- | --- |
| TD-001 | Single Git repository | Accepted |
| TD-002 | React | Accepted |
| TD-003 | TypeScript | Accepted |
| TD-004 | Vite | Accepted |
| TD-005 | Tailwind CSS v4 | Accepted |
| TD-006 | Redux Toolkit | Accepted |
| TD-007 | RTK Query | Accepted |
| TD-008 | React Hook Form | Accepted |
| TD-009 | Zod, on both client and server | Accepted |
| TD-010 | Framer Motion | Accepted |
| TD-011 | Node.js | Accepted |
| TD-012 | Express.js | Accepted |
| TD-013 | MongoDB | Accepted |
| TD-014 | Mongoose | Accepted. Amended in M4.1 |
| TD-015 | JWT authentication | Accepted |
| TD-016 | Refresh tokens with httpOnly cookies, and session lifetimes | Accepted, owner to confirm lifetimes |
| TD-017 | Cloudinary | Accepted |
| TD-018 | REST API | Accepted |
| TD-019 | Layered architecture | Accepted |
| TD-020 | Feature-based frontend organization | Accepted |
| TD-021 | Custom Admin CMS | Accepted |
| TD-022 | Production documentation approach | Accepted |
| TD-023 | Article content format: restricted Markdown | Accepted |
| TD-024 | Client routing: React Router | Accepted |
| TD-025 | Accessible UI primitives | Accepted |
| TD-026 | Password hashing: Argon2id | Accepted |
| TD-027 | Rate limiting: tool and values | Accepted, owner to confirm values |
| TD-028 | Logging: structured logs and retention | Accepted |
| TD-029 | Security headers, content security policy, and cross-origin stance | Accepted |
| TD-030 | Cross-site request protection details | Accepted |
| TD-031 | Image upload handling and processing policy | Accepted |
| TD-032 | Media organization and cleanup | Accepted, owner to confirm |
| TD-033 | Database indexes and uniqueness enforcement | Accepted. Amended in M4.1 |
| TD-034 | Fixed identifiers for single-record entities, and the operations tool | Accepted, owner to confirm |
| TD-035 | Public address generation | Accepted |
| TD-036 | Web Delivery: page metadata, not-found statuses, crawler rules | Accepted, sitemap owner to confirm |
| TD-037 | HTTP caching policy | Accepted |
| TD-038 | Package manager and dependency policy | Accepted |
| TD-039 | Code quality tooling | Accepted |
| TD-040 | Hosting requirements and platform class | Accepted. Vendor chosen in TD-050 |
| TD-041 | Backup and data protection requirements | Accepted. Procedure deferred |
| TD-042 | Monitoring and alerting | Accepted |
| TD-043 | Date and time conventions | Accepted |
| TD-044 | Fonts and static assets | Accepted |
| TD-045 | Browser support policy | Accepted |
| TD-046 | Configuration management | Accepted |
| TD-047 | Process lifecycle and graceful shutdown | Accepted. Amended in M4.1 |
| TD-048 | Testing tools | Accepted |
| TD-049 | Project layout, module template, aliases, and boundary rules | Accepted. Amended in M4.1 |
| TD-050 | Production hosting, domain, database, media account, secrets, and cost | Accepted, owner to confirm |

---

### 4.2 Foundation decisions (approved stack and structure)

#### TD-001 — Single Git repository

| Field | Detail |
| --- | --- |
| **Decision** | Keep all code and planning documents in one repository, with `client/` and `server/` as independent code areas |
| **Context** | One developer. Two applications that change together whenever the API contract changes. Documents are versioned alongside code |
| **Alternatives Considered** | (a) Separate repositories for client and server. (b) One repository with workspace tooling and shared packages. (c) Separate repositories plus a shared types package |
| **Selected Option** | One repository, two independent areas, no workspace tooling |
| **Reason for Selection** | A contract change and its code on both sides land in one commit, which keeps history coherent. There is one place to look, which suits a solo developer and a portfolio reviewer. Workspace tooling is justified only by shared code, which ADR-21 deliberately avoids |
| **Why Alternatives Were Rejected** | (a) Every contract change becomes two coordinated changes in two places. (b) Adds tooling for a benefit the project does not use. (c) Adds a third repository and a publishing workflow for a small amount of shared code |
| **Trade-offs** | No tooling-enforced boundary between areas, so discipline is required. Lockfiles and tool configuration exist twice. The history mixes client and server changes |
| **Long-Term Impact** | The areas are independent enough to split later. If shared code is ever needed, a third area can be added without moving the existing two |

#### TD-002 — React

| Field | Detail |
| --- | --- |
| **Decision** | Build the client as a React single-page application, using the current stable major version |
| **Context** | The client has a public area and an admin area, interactive forms, and a Markdown editor. Search visibility is required (FR-SEO) but content changes only through the owner |
| **Alternatives Considered** | Next.js (a React framework with server rendering), Vue, SvelteKit, Angular, Solid |
| **Selected Option** | React as a single-page application. Page metadata for search and sharing is supplied by Web Delivery (TD-036) |
| **Reason for Selection** | It is the approved stack. It has the largest ecosystem and the widest recognition among the target audience (hiring engineers). Mature accessibility primitives and form libraries exist. Current React supports page titles and metadata natively, which removes a dependency |
| **Why Alternatives Were Rejected** | Next.js would solve search visibility with server rendering, but it would pull routing, rendering, and part of the backend into the framework, overlapping with the approved Express API and the one-origin design (ADR-03, ADR-14). The SEO need is met within the approved stack, so the "critical architectural reason" test is not met (Section 10.3). The other frameworks would depart from the approved stack with no requirement driving it |
| **Trade-offs** | Page content is rendered in the browser, which some crawlers handle less well than metadata. React leaves many choices open (routing, state), which this document therefore has to make |
| **Long-Term Impact** | If search results show a real indexing problem, server rendering can be added at the Web Delivery boundary (Section 9) without replacing React |

#### TD-003 — TypeScript

| Field | Detail |
| --- | --- |
| **Decision** | Use TypeScript in strict mode on both client and server |
| **Context** | A written API contract with 70 endpoints and fixed field names. A solo developer who must be able to refactor safely |
| **Alternatives Considered** | JavaScript with JSDoc types. Plain JavaScript |
| **Selected Option** | TypeScript, strict, with no implicit untyped values |
| **Reason for Selection** | Mismatches with the contract show up when writing code, not in use. Refactoring is safer. It documents intent. It is part of the approved stack and a recognized professional signal |
| **Why Alternatives Were Rejected** | JSDoc typing is weaker and less commonly supported by tools. Plain JavaScript gives up the main protection against contract drift |
| **Trade-offs** | A build step. Types must be written on both sides, because no code is shared (ADR-21). Types vanish at runtime, so runtime validation is still required (TD-009) |
| **Long-Term Impact** | Strong refactoring support as the project grows. Types become the first line of contract conformance |

#### TD-004 — Vite

| Field | Detail |
| --- | --- |
| **Decision** | Use Vite as the client build tool and development server |
| **Context** | A single-page application whose built files are served by the Express server (ADR-03). Developers need fast feedback and one origin in development |
| **Alternatives Considered** | Create React App, custom Webpack, Parcel, a framework toolchain (Next.js), Rsbuild |
| **Selected Option** | Vite |
| **Reason for Selection** | It is the approved stack, and the current standard for React single-page applications. It is fast in development and produces fingerprinted, split bundles in production (needed by TD-037 and Section 17 of the architecture). Its development proxy keeps one origin in development, matching production |
| **Why Alternatives Were Rejected** | Create React App is no longer maintained. A hand-built Webpack setup costs more time for no gain here. Parcel and Rsbuild have smaller ecosystems. A framework toolchain is rejected with TD-002 |
| **Trade-offs** | Development and production builds differ slightly, so production-like checks are needed before release. Plugin compatibility must be checked on major upgrades |
| **Long-Term Impact** | Source code uses standard modules, so changing build tools later is low cost |

#### TD-005 — Tailwind CSS v4

| Field | Detail |
| --- | --- |
| **Decision** | Use Tailwind CSS v4 for styling, with all colors, type, and spacing defined as shared design tokens |
| **Context** | Consistency across public and admin areas (BR-015), a strict content security policy, accessibility requirements, and a single developer who needs to style quickly |
| **Alternatives Considered** | Bootstrap, CSS Modules, runtime CSS-in-JS (styled-components, Emotion), build-time CSS-in-JS, Sass |
| **Selected Option** | Tailwind v4, configured through design tokens. Reusable components wrap repeated utility combinations |
| **Reason for Selection** | It is the approved stack. Utilities plus tokens keep the visual language consistent and the generated CSS small. There is no styling runtime, which suits the content security policy (TD-029) and performance. Tokens centralize the look, leaving room for later theme work |
| **Why Alternatives Were Rejected** | Bootstrap imposes a recognizable look, which conflicts with the aim of distinct, professional presentation. CSS Modules lack a shared token system by default. Runtime CSS-in-JS adds runtime cost and complicates the content security policy. Sass offers no token or utility system |
| **Trade-offs** | Verbose markup. Requires recent browsers, in line with the constraint "current versions of modern browsers" (TD-045). Without discipline, ad hoc values undermine consistency, so values come from tokens and repeated patterns become components |
| **Long-Term Impact** | Dark mode and theme work, both deferred, become token changes rather than rewrites |

#### TD-006 — Redux Toolkit

| Field | Detail |
| --- | --- |
| **Decision** | Use Redux Toolkit for client-only state: session status, notifications, the pending edit snapshot, and the unsaved-changes flag |
| **Context** | RTK Query (TD-007) requires a store. Client-only state is small and well defined (`ARCHITECTURE_DESIGN.md` Section 6.4) |
| **Alternatives Considered** | React Context with reducers, Zustand, Jotai, no global state |
| **Selected Option** | Redux Toolkit, with a strict rule that server data is never copied into it |
| **Reason for Selection** | The store already exists for RTK Query, so a second state library would add a dependency for no gain. Its conventions are consistent and well understood, and its developer tools help debugging |
| **Why Alternatives Were Rejected** | Context re-renders broadly and would need its own conventions. Zustand and Jotai would add a second state system next to the store that RTK Query requires |
| **Trade-offs** | More ceremony than lighter libraries for very little state. The risk of misuse as a data cache is controlled by the rule above |
| **Long-Term Impact** | If client-only state stays this small, the store's role stays small. Growth in client state would be reviewed against the rule |

#### TD-007 — RTK Query

| Field | Detail |
| --- | --- |
| **Decision** | Use RTK Query as the single mechanism for all API access and server-state caching |
| **Context** | The client reads and changes data through 70 endpoints. Writes must refresh related reads. Public reads must not be served stale across page loads (BR-006). Session renewal must happen once, even when several requests fail together |
| **Alternatives Considered** | TanStack Query, SWR, hand-written fetching with hooks |
| **Selected Option** | RTK Query, with a wrapper around the base request layer for session renewal and error normalization |
| **Reason for Selection** | It is the approved stack and integrates with the store. Tag-based invalidation matches the architecture's rule that each write declares what it makes stale. Typed endpoint definitions keep the contract visible in one place |
| **Why Alternatives Were Rejected** | TanStack Query and SWR are capable, but add a second data library beside an existing store. Hand-written fetching rebuilds caching and invalidation by hand |
| **Trade-offs** | Tied to Redux. Slightly steeper to learn than lighter libraries. Cache lifetimes need explicit configuration so public data revalidates on page entry |
| **Long-Term Impact** | All API knowledge sits in the data-access layer, so contract changes touch one place |

#### TD-008 — React Hook Form

| Field | Detail |
| --- | --- |
| **Decision** | Use React Hook Form for every form |
| **Context** | About 20 forms, including long ones (project, article). Server errors arrive keyed by field path and must appear next to fields (FR-ERR-005). Forms must warn on unsaved changes |
| **Alternatives Considered** | Formik, React Final Form, TanStack Form, hand-managed form state |
| **Selected Option** | React Hook Form with Zod-based input rules |
| **Reason for Selection** | It is the approved stack. Uncontrolled inputs keep large forms fast. It supports setting errors on fields from server responses, tracking unsaved changes, and integrating with Zod |
| **Why Alternatives Were Rejected** | Formik is less actively developed and re-renders more. Hand-managed state repeats validation and error plumbing in every form |
| **Trade-offs** | The uncontrolled model takes learning. Custom inputs, such as the Markdown editor, need a controlled wrapper |
| **Long-Term Impact** | Forms follow one pattern, which keeps new forms cheap |

#### TD-009 — Zod, on both client and server

| Field | Detail |
| --- | --- |
| **Decision** | Use Zod for input rules on the client and for request and configuration validation on the server |
| **Context** | The technology context lists Zod for the client only. The server needs a validation approach, and ADR-21 rules out shared code. FR-VAL-016 requires the same checks however a request is sent |
| **Alternatives Considered** | Server: Joi, Yup, Valibot, class-validator, express-validator. Client: Yup, Valibot |
| **Selected Option** | Zod on both sides, with each side writing its own schemas from the contract. Server schemas reject unknown fields. Configuration is validated with Zod at startup (TD-046) |
| **Reason for Selection** | One library and one mental model across both sides. TypeScript types come from the schemas, so types and rules do not drift within a side. It supports the strict "unknown and read-only fields are rejected" rule |
| **Why Alternatives Were Rejected** | Joi and express-validator are server-only, adding a second library and a second way of working. class-validator relies on decorators and classes, which does not fit this design. Yup has weaker type inference |
| **Trade-offs** | Schemas still exist twice (ADR-21). Zod's errors must be translated into the API's detail codes (`REQUIRED`, `TOO_LONG`, and so on). Client bundle includes the library |
| **Long-Term Impact** | If drift between sides becomes a problem, the same library makes a later shared area easy (Section 9) |

#### TD-010 — Framer Motion

| Field | Detail |
| --- | --- |
| **Decision** | Use Framer Motion for a small, defined set of animations, applied through one wrapper |
| **Context** | The Vision principle "professional over flashy". The requirement that animation never be needed to understand content and that reduced motion is respected (FR-A11Y-008) |
| **Alternatives Considered** | CSS transitions only, React Spring, GSAP, Auto Animate |
| **Selected Option** | Framer Motion, limited to page and section transitions, list reveals, and dialog transitions, with a global setting that follows the visitor's reduced-motion preference |
| **Reason for Selection** | It is the approved stack. It handles exit animations and layout changes that CSS cannot do simply. A global reduced-motion setting delivers FR-A11Y-008 in one place |
| **Why Alternatives Were Rejected** | CSS alone cannot animate elements leaving the page cleanly. React Spring and GSAP add weight and a different model for no added need |
| **Trade-offs** | Added bundle weight. The temptation to over-animate, controlled by the defined pattern set and review against the Vision. The package is now distributed under the name Motion, so the installed name must be checked |
| **Long-Term Impact** | Animation stays easy to reduce or replace, because it is applied through one wrapper |

#### TD-011 — Node.js

| Field | Detail |
| --- | --- |
| **Decision** | Run the server on Node.js, using the current Active LTS line, pinned by a version file, and moved forward when that line leaves active support |
| **Context** | A TypeScript backend, a JavaScript runtime shared with the client toolchain, and hosting on a managed platform |
| **Alternatives Considered** | Deno, Bun, a different language and runtime |
| **Selected Option** | Node.js LTS |
| **Reason for Selection** | It is the approved stack, the most widely supported runtime, and available on every candidate hosting platform. LTS gives a predictable support window |
| **Why Alternatives Were Rejected** | Deno and Bun are viable, but have less hosting and library coverage, and gain nothing measurable here. A different language would split the project across two ecosystems |
| **Trade-offs** | LTS lines require periodic upgrades. Native packages, such as password hashing (TD-026), must build on the hosting platform |
| **Long-Term Impact** | A routine upgrade every year or two. The runtime is rarely the limiting factor at this scale |

#### TD-012 — Express.js

| Field | Detail |
| --- | --- |
| **Decision** | Use Express, on its current major version (5), as the HTTP framework |
| **Context** | A fixed middleware pipeline (`ARCHITECTURE_DESIGN.md` Section 7.3), thin controllers, and a central error handler |
| **Alternatives Considered** | Fastify, Koa, NestJS, Hono |
| **Selected Option** | Express 5 |
| **Reason for Selection** | It is the approved stack and the most familiar. Its pipeline model matches the architecture directly. Version 5 passes errors from asynchronous handlers to the error handler automatically, which makes the central error handling (ADR-19) simple and reliable |
| **Why Alternatives Were Rejected** | Fastify is faster, but performance is not a constraint at this scale, and its plugin model would add a learning cost. NestJS brings its own structure and dependency injection, which would duplicate this project's explicit layers. Koa and Hono have smaller middleware ecosystems for the items needed here |
| **Trade-offs** | Express is unopinionated, so structure depends on discipline and the architecture document. Version 5 is newer, so each middleware must be checked for compatibility |
| **Long-Term Impact** | Controllers are thin and contain no rules, so replacing the framework later would be contained to the edge |

#### TD-013 — MongoDB

| Field | Detail |
| --- | --- |
| **Decision** | Store all data in MongoDB, hosted on Atlas |
| **Context** | Nine self-contained entities with embedded structures and no cross-record references (`DATABASE_DESIGN.md`). Small volume. One owner |
| **Alternatives Considered** | PostgreSQL, SQLite, content as files in the repository, a managed key-value store |
| **Selected Option** | MongoDB on Atlas |
| **Reason for Selection** | It is the approved stack. The document model matches the design, in which records stand alone and contain their own lists. Content shapes can evolve without migrations. Atlas removes database operations from a solo developer |
| **Why Alternatives Were Rejected** | PostgreSQL would also work well, but its strengths (joins, foreign keys, reporting) are not needed while records do not reference one another. Changing is not justified by a critical reason. SQLite is hard to operate on managed hosting and with one server instance. Files in the repository cannot support a CMS |
| **Trade-offs** | No referential integrity from the database, which is acceptable because the design has no references. Multi-record transactions are not used (ADR-24). Case-insensitive uniqueness needs a specific index setting (TD-033). Backup quality depends on the chosen tier (TD-041) |
| **Long-Term Impact** | If relational needs appear (multiple authors, reporting), the repository layer limits the cost of change, though a data migration would still be significant |

#### TD-014 — Mongoose

| Field | Detail |
| --- | --- |
| **Decision** | Use Mongoose in the model layer only, inside repositories, in strict mode, with plain-object reads for query results |
| **Context** | The data layer must enforce the entity rules at the data level (`DATABASE_DESIGN.md` Section 8, `ARCHITECTURE_DESIGN.md` Section 7.5) |
| **Alternatives Considered** | The native MongoDB driver, Prisma, Typegoose |
| **Selected Option** | Mongoose, with schemas matching `DATABASE_DESIGN.md`, automatic created and updated times, and the internal version marker never exposed |
| **Reason for Selection** | It is the approved stack. Schema-level required fields, limits, and allowed values are the "data level" of the three-level validation model. Its TypeScript support is mature |
| **Why Alternatives Were Rejected** | The native driver would move all rules into hand-written code. Prisma's MongoDB support adds a generation step and constraints for no clear gain. Typegoose adds decorators and a layer over Mongoose |
| **Trade-offs** | An abstraction with magic (hooks, defaults) that must be used sparingly. Some type-safety gaps. Major upgrades can be disruptive. Business rules are kept out of schema hooks so they stay in services |
| **Long-Term Impact** | Repositories contain the blast radius. A change of library would affect only the data layer |
| **Amendment (M4.1)** | **Strict mode throws.** `strict` and `strictQuery` are set to `'throw'`: a write of an undeclared field, or a filter on one, is an error. The library's `strictQuery: true` removes the unknown field from a filter instead, so a misspelled filter in a bulk delete or update would act on every record. A strictness failure is a server defect and is reported as `INTERNAL_ERROR`. **Placement.** The data library lives in `server/src/database/` (connection, conventions, error translation, plain records), a new layer element of TD-049. Lint allows importing `mongoose` and `mongodb` only in that folder, in `*.model.ts`, in `*.repository.ts`, and in tests. **Conventions.** Every schema is built with `schemaOptions()`: strict in throw mode, automatic `createdAt` and `updatedAt` stored as UTC dates, and no `__v` in `toJSON` or `toObject`. `__v` stays stored, because it protects arrays against concurrent edits, and a repository removes it from every plain record with `toPlainRecord`. That last rule is a review convention. Lint and types cannot enforce it. **Error translation.** Every repository operation runs through `translateDataErrors`. A duplicate key becomes the duplicate error the entity defines, such as `DuplicateSkillError`, and otherwise an `InternalError`, because `API_DESIGN.md` Section 13.2 defines no other client-visible duplicate and generates public addresses unique. A schema validation failure becomes `ValidationFailedError`, and a field inside an embedded structure is named by its whole path, such as `professionalLinks[0].address`. Any other failure passes unchanged. Logged causes name fields and never values, and the stored identifier `_id` is named `id`. **Driver limits.** Pool size 10, server selection 10 s, connect 10 s, and socket 45 s are constants in the connection module. They protect the server and do not differ per deployment, so they are not configuration (`ARCHITECTURE_DESIGN.md` Section 14). A deployment that needs other values adds them to configuration in the three places of TD-046. **Runtime outage.** Mapping an unreachable database after startup to `503 SERVICE_UNAVAILABLE` (`ARCHITECTURE_DESIGN.md` Section 12.2) belongs to Milestone 5.2, the first request path that reaches the database | |

#### TD-015 — JWT authentication

| Field | Detail |
| --- | --- |
| **Decision** | Use signed JSON Web Tokens as the access credential and the renewal credential. Sign with a symmetric algorithm, with a separate secret for each credential type, and fix the permitted algorithm explicitly. Include only the admin identifier, issue time, expiry, and, for the renewal credential, the session start time. Check each credential's issue time against the User's `sessionsValidFrom` |
| **Context** | The approved stack uses JWT. There is one Admin. The server both issues and verifies credentials. `DATABASE_DESIGN.md` provides `sessionsValidFrom`, and no session entity (P-4) |
| **Alternatives Considered** | Server-side sessions with a session store. Opaque tokens. An external identity provider. Passkeys only |
| **Selected Option** | JWTs as described, using a maintained standards-based library such as `jose`, verified at implementation start |
| **Reason for Selection** | It is the approved choice. It needs no session store or new entity. Each request needs only one small lookup (the User record) to honor `sessionsValidFrom`. One trusted party issues and verifies, so a symmetric key is sufficient and simpler than a key pair |
| **Why Alternatives Were Rejected** | Server-side sessions allow per-session revocation, but need a session store and entity, which the data design deliberately avoids, and the approved stack is JWT. An external identity provider adds a third-party dependency, cost, and a new entry in the dependency list for a single user. Passkeys are not in the approved requirements |
| **Trade-offs** | Revocation is all-or-nothing through `sessionsValidFrom`, so sign-out ends all devices (A-14 in `ARCHITECTURE_DESIGN.md`). The signing secrets are critical and must be protected, kept distinct, and replaceable. JWT misuse is a known risk, mitigated by fixing the algorithm, validating every claim, and using short lifetimes |
| **Long-Term Impact** | A move to multiple administrators would need per-session records and role claims (Section 9). Changing the secret ends all sessions, which is acceptable for one Admin |
| **Amendment (M5.1)** | **Library verified.** `jose` 6.2.19 (MIT, no dependencies of its own) was checked on 2 December 2026 against the npm registry and its repository. It is maintained: release 6.2.19 was published on 30 November 2026, and 8 releases (6.2.12 to 6.2.19) fell between 5 September and 30 November. The repository `panva/jose` is not archived, its last push was the same day as that release, and it shows no open issues. Its security policy names the 6.x line as supported with no end-of-life date and gives a private advisory channel. **Placement.** `server/src/utils/session-credentials.ts` (issue, verify, expiry, validity moment) and `server/src/utils/session-cookies.ts` (set and clear), beside the password module of M4.3 and under the same layer rules. They take their settings as values, so they do not import the configuration layer, and they write no log entry. **Fixed algorithm.** HS256 is a constant, and every check passes it as the only permitted algorithm. The header of a credential is never used to choose how to check it. "none" in any letter case, HS384, HS512, and a header rewritten after signing are refused. **Claims.** `sub` (the admin identifier), `iat`, `exp`, and for the renewal credential `sst` (the session start). A credential with another claim, with a missing claim, with a fractional or text time, or with an expiry not after its issue time is refused. **Re-derived expiry.** A verified credential is valid only until the earlier of its stored expiry and the expiry worked out again from its claims and the current settings. A lifetime lowered in configuration therefore applies to credentials already issued, at the next check. **Whole seconds.** Credentials store seconds, so every comparison is made in whole seconds. A credential whose expiry second has arrived is expired. **Validity-moment boundary.** A credential issued in the same second as `sessionsValidFrom` is **valid**: it is refused only when its issue time is earlier, with both sides cut to whole seconds. Password change (M5.4) moves the moment and then issues fresh credentials to the Admin's own session, usually in the same second, and those must work. The cost is a window of under one second: a credential issued earlier in the very second of a sign-out or reset is not refused. The comparison uses the issue time and not the session start, because a password change issues new credentials to the Admin's own session at the moment itself, and they begin a session of their own (M5.4, TD-016). Verification does not read the User. The caller (M5.2 to M5.4) reads it and calls `isIssuedBeforeValidityMoment`. **Failure reasons.** Verification returns `invalid`, `expired`, or `past_maximum_lifetime`. They are for tests and for a caller's own security log. A response never carries them: each ends in the same error code |

#### TD-016 — Refresh tokens with httpOnly cookies, and session lifetimes

| Field | Detail |
| --- | --- |
| **Decision** | Carry both credentials in cookies that scripts cannot read, restricted to secure connections and to this site only. Do not set a domain on them. Limit the renewal credential to the renewal address. Re-issue the renewal credential on every renewal. Set access lifetime to **15 minutes**, inactivity limit to **2 hours**, and absolute maximum session length to **24 hours**. The values are configuration |
| **Context** | FR-AUTH-005 requires that an active Admin is not interrupted, that an idle session ends, and that no session lasts forever. The values were deferred to this document (`API_DESIGN.md` OI-3) |
| **Alternatives Considered** | Credentials in browser storage sent as a header. Non-rotating renewal credentials. Renewal credential rotation with reuse detection. Longer (days) or shorter (minutes) windows |
| **Selected Option** | Cookie-based credentials with the lifetimes above. The renewal credential's expiry is the earlier of "inactivity limit after renewal" and "24 hours after session start" |
| **Reason for Selection** | Scripts cannot read the cookies, which limits damage from a page-script flaw. The 15-minute access life keeps exposure short. Renewals happen on activity, so long editing sessions continue. A 2-hour inactivity limit and a 24-hour cap suit an owner who uses the admin area in short bursts, and are conservative for a single-user site with private messages |
| **Why Alternatives Were Rejected** | Browser storage can be read by any script that runs on the page. Rotation with reuse detection needs per-token state, which the design avoids. Windows of days increase exposure with no benefit for infrequent use |
| **Trade-offs** | Cookie credentials require protection against cross-site requests (TD-030). Same-site cookies require the client and API to share a site (ADR-03). A visit longer than 24 hours, or a break of more than 2 hours, requires signing in again. Values may need tuning after real use |
| **Long-Term Impact** | Lifetimes are configuration and can be tuned without a code change. A multi-administrator design would add per-session records |
| **Amendment (M5.1)** | **Cookies.** The access cookie is `access_credential` with the path `/api/v1`, so the admin and session addresses receive it. The renewal cookie is `renewal_credential` with the path `/api/v1/auth/refresh` (`RENEWAL_PATH`), so no other request carries it. Both are `HttpOnly`, `Secure`, `SameSite=Strict`, have no `Domain`, and live as long as their credential (`Max-Age`). All of them are written by one function, so setting and clearing use identical flags and a clear always matches the cookie it clears. **Not configuration.** The flags and paths are constants and not settings: they are the security promise of this decision, and a switch could be left off in production. What varies with the deployment is configuration: both secrets, and the three lifetimes (`ACCESS_TOKEN_TTL_SECONDS`, `SESSION_INACTIVITY_LIMIT_SECONDS`, `SESSION_MAX_LIFETIME_SECONDS`), which already existed from M1. A cookie's life follows the configured lifetime of its credential. **Local development.** The server always sends `Secure`. Chrome and Firefox accept it from `http://localhost`, Safari does not, and the README ("Session cookies in local development") records what was verified and how |
| **Amendment (M5.3)** | **Guard.** The session check is a middleware attached to the admin route group when the group is created (`createRouteGroups`), before any module can add a route, and `createApp` cannot be called without it. A route added to the group later is protected without anything attached to it, and so is an address under the group that matches no route. A route outside the group that needs a signed-in Admin (`GET /auth/me`) attaches the same guard. **Which refusal answers what.** No access credential, or one that is not authentic (not a credential, tampered, signed with another secret or algorithm, a renewal credential in the access cookie, wrong claims): `401 UNAUTHENTICATED`. An authentic access credential that has expired, was issued before `sessionsValidFrom`, or names no Admin: `401 SESSION_EXPIRED`. An expired credential is refused before the User is read, so only an authentic, unexpired credential costs a database read. **Renewal (AUTH-02).** `POST /api/v1/auth/refresh` reads the renewal cookie only, which the browser sends to that address only, and the guard never reads it. It checks signature, expiry (the inactivity limit), the maximum session length, and `sessionsValidFrom`, then issues both credentials again from one moment, with the original session start. Every failure is `401 SESSION_EXPIRED` and sets no cookie, because the contract gives renewal no other answer and a response must not say why a forged credential failed. **Limit that follows from the design.** The maximum session length is carried by the renewal credential (`sst`), and an access credential has no session start. A renewal in the last seconds before the maximum therefore issues an access credential that lasts up to its own lifetime (15 minutes) past the maximum, and no further renewal is possible. The session cannot be extended, and the extra exposure is bounded by the access lifetime |
| **Amendment (M5.4)** | **Sign-out.** A sign-out moves `sessionsValidFrom` to now only when the request's access credential proves a session (authentic, unexpired, not issued before the validity moment, naming the Admin: the guard's own decision). A request that proves no session still gets `204` and both cookies cleared, and changes nothing. The endpoint is open to every visitor of the site, and the origin check does not stop a visitor who sets the header by hand, so ending the Admin's sessions on request from anyone would let any visitor sign the Admin out. The renewal cookie is sent to the renewal address only, so sign-out cannot use it: a client whose access credential has ended renews first (AUTH-02) and then signs out, so the request carries a valid access credential. **Password change** starts a session of its own: the requesting session's new credentials are both issued at the moment of the change, and the session start is that moment, so the maximum session length counts from the change. The old session start is only in the renewal credential, which the password address never receives (renewal credential exposure is unchanged), and the Admin has just proved the password again, which is what a sign-in is. The new credentials are issued no earlier than the stored validity moment, so a clock that is behind the one that moved the moment cannot make them invalid. **Validity boundary** unchanged (TD-015): a credential issued in the same second as a sign-out or password change is not refused, which is under one second. **Order of writes** in a password change: new password first, then the validity moment (the order of the reset, TD-034), so no sign-in with the old password can begin after the change and outlive it. A failure of the second step is reported as an internal error with the password already stored, and changing the password again finishes the job |

#### TD-017 — Cloudinary

| Field | Detail |
| --- | --- |
| **Decision** | Store images with Cloudinary, accessed only through the media gateway with the vendor's server SDK |
| **Context** | Images for projects, articles, the profile, and sharing. A 5 MB limit. Limited hosting budget. Public delivery by address |
| **Alternatives Considered** | Object storage with a separate CDN, local disk on the application server, storing images in the database |
| **Selected Option** | Cloudinary |
| **Reason for Selection** | It is the approved stack and listed in `SCOPE.md` dependencies. It stores, optimizes, and delivers images through a CDN, which removes work from a solo developer. It can limit image dimensions on upload and optimize format and quality on delivery (TD-031) |
| **Why Alternatives Were Rejected** | Object storage plus a CDN needs assembling and configuring several pieces. Local disk is lost with the host and does not scale. Database storage inflates the database and slows reads |
| **Trade-offs** | A third-party dependency with usage limits and possible costs. Addresses follow the vendor's format. Public images are reachable by anyone who has the address |
| **Long-Term Impact** | The gateway isolates the vendor. Stored data (`assetId`, `assetAddress`) is enough to migrate images elsewhere |

#### TD-018 — REST API

| Field | Detail |
| --- | --- |
| **Decision** | Expose resources as a versioned REST API, as set out in `API_DESIGN.md` |
| **Context** | Two first-party clients, a fixed set of resources, and a need for a documented, reviewable contract |
| **Alternatives Considered** | GraphQL, tRPC, RPC-style endpoints |
| **Selected Option** | REST over HTTP and JSON, versioned in the path |
| **Reason for Selection** | The data is naturally resource-shaped. HTTP caching and status codes carry meaning. The contract is language-independent and easy to read |
| **Why Alternatives Were Rejected** | GraphQL's flexible queries are not needed for fixed screens, and it adds server complexity. tRPC relies on shared types, which ADR-21 avoids, and it couples the clients tightly to the server's code. RPC-style endpoints lose the benefits of HTTP semantics |
| **Trade-offs** | Many endpoints (70). Some over- or under-fetching, reduced by summary list shapes and the aggregated Dashboard call |
| **Long-Term Impact** | Additive change under `/api/v1`. A different style could be added beside it if a need proved it (Section 9) |

#### TD-019 — Layered architecture

| Field | Detail |
| --- | --- |
| **Decision** | Implement the server as routes, controllers, services, repositories, and models, wired together by plain function and module composition, with no dependency injection framework |
| **Context** | `ARCHITECTURE_DESIGN.md` Section 7 |
| **Alternatives Considered** | Hexagonal or clean architecture with ports and adapters throughout. Logic inside route handlers. A dependency injection container |
| **Selected Option** | The five layers, with gateways for external services only |
| **Reason for Selection** | It gives each kind of code one place and makes each layer testable alone. It is the smallest structure that separates rules from HTTP and storage |
| **Why Alternatives Were Rejected** | Full hexagonal structure is more ceremony than a single-owner application needs. Logic in handlers puts rules where they cannot be tested or reused. A container adds a framework to learn for a small, explicit composition |
| **Trade-offs** | More files for simple operations. Layer discipline relies on review and on lint rules (TD-039) |
| **Long-Term Impact** | A new module follows the template. Layers can be tightened or loosened as the project grows |

#### TD-020 — Feature-based frontend organization

| Field | Detail |
| --- | --- |
| **Decision** | Organize client code by feature, with shared UI, data access, state, and utilities beneath them |
| **Context** | Nine public features and ten admin features, each with its own pages, forms, and data definitions |
| **Alternatives Considered** | Organizing by technical type (all components together, all hooks together). Atomic design |
| **Selected Option** | Feature slices over shared layers, with the dependency rules in `ARCHITECTURE_DESIGN.md` Section 6.1 |
| **Reason for Selection** | Everything a feature needs is found together, so changes stay local. It mirrors the module structure on the server, so the same names appear on both sides |
| **Why Alternatives Were Rejected** | Type-based layout scatters one feature across many places. Atomic design classifies components by size, not by purpose |
| **Trade-offs** | Deciding when something is shared takes judgment. Duplication can appear before extraction |
| **Long-Term Impact** | Features can be added or removed with little effect on others. The concrete layout is decided at implementation planning (Section 14, C-2) |

#### TD-021 — Custom Admin CMS

| Field | Detail |
| --- | --- |
| **Decision** | Build the content management area as part of the application |
| **Context** | The Problem Statement identifies the absence of owner-managed content as a core problem. The Vision calls the platform's own engineering evidence part of its value. The management needs are small and specific |
| **Alternatives Considered** | A headless CMS service or self-hosted product. Content as Markdown files in the repository. A website builder |
| **Selected Option** | A custom Admin CMS, limited to the modules in `SCOPE.md` |
| **Reason for Selection** | It is the approved scope. It demonstrates CMS design, authentication, and content lifecycle, which are the engineering evidence the project exists to provide. It gives full control over publishing rules, visibility, and the data model |
| **Why Alternatives Were Rejected** | A headless CMS would speed content management, but removes the thing being demonstrated, adds a dependency and its cost, and imposes its own data model and interface. Files in a repository cannot serve a non-developer workflow or support draft and publish states without tooling. Builders are the "template portfolios" the Problem Statement sets out to improve on |
| **Trade-offs** | Substantial effort. Security and maintenance are the owner's responsibility. Features stay deliberately minimal |
| **Long-Term Impact** | The Scope Change Policy and the Vision boundary ("not a CMS for everyone") keep it from turning into a general product |

#### TD-022 — Production documentation approach

| Field | Detail |
| --- | --- |
| **Decision** | Plan in phases with a reviewed document per phase, work contract-first, keep documents in the repository, and update the earlier document before changing anything that contradicts it |
| **Context** | The project must show professional practice (Vision O-6). A solo developer risks drift between intent and code (Problem Statement R-3) |
| **Alternatives Considered** | Code first with a README. A wiki or notes tool outside the repository. Short decision records only |
| **Selected Option** | The eight-document chain from Problem Statement to Technical Decisions, each with a consistency section, versioned with the code |
| **Reason for Selection** | Each document narrows the question for the next. Written contracts prevent drift. Versioning with code lets a code change and its document update be reviewed together |
| **Why Alternatives Were Rejected** | A README alone does not carry reasoning or boundaries. A wiki separates documents from code and invites staleness. Decision records alone lack the requirements and contract they depend on |
| **Trade-offs** | Time spent writing. A risk that documents go stale, mitigated by the rule below |
| **Long-Term Impact** | Documents change in the same change as code that affects them. Document headers carry version and status. New decisions are added here with the next identifier |

---

### 4.3 Decisions delegated by earlier documents

#### TD-023 — Article content format: restricted Markdown

| Field | Detail |
| --- | --- |
| **Decision** | Store article bodies as Markdown text, restricted to a defined subset, validated on the server and displayed through a renderer that never executes raw HTML |
| **Context** | `API_DESIGN.md` OI-1 and `DATABASE_DESIGN.md` C-13 left the format open. Requirements: one text field up to 100,000 characters, headings, paragraphs, lists, links, quotations, code excerpts, and images with text alternatives (FR-ADMIN-BLOG-002), safe display, and a way to list every image an article uses |
| **Alternatives Considered** | (a) HTML produced by a visual editor, sanitized. (b) A structured document model from a rich-text editor. (c) Markdown permitting raw HTML. (d) MDX |
| **Selected Option** | Markdown limited to: headings (levels 2 to 4, since the article title is the page's main heading), paragraphs, emphasis, lists, block quotes, links, inline and fenced code, and images. Raw HTML is not allowed. Link addresses must use web or email schemes. Image sources must be this article's media addresses |
| **Reason for Selection** | Safety by construction: with raw HTML removed from the format itself, there is no markup to sanitize. Image text alternatives are part of the syntax, and an image with an empty text alternative is, by convention, decorative, which maps to `isDecorative`. Parsing the body yields the exact list of images, satisfying the architecture's cleanup requirement. The text is compact, portable, and diff-friendly. The same subset can be checked on the server and rendered on the client |
| **Why Alternatives Were Rejected** | (a) Needs a sanitizer on both ends and a heavy editor, and a missed sanitization is an XSS flaw. (b) Needs a large editor dependency and a format specific to it, which is harder to validate and to move. (c) Reintroduces the sanitization problem. (d) Lets content execute components, which is the opposite of safe |
| **Trade-offs** | The author writes simple syntax instead of using a visual editor, softened by a toolbar and a live preview (see the editor note below). Tables and other advanced elements are not available, because the requirements do not list them. Code highlighting is not included, as it is not required. The server cannot tell a forgotten text alternative from a deliberate empty one, so enforcement relies on the upload endpoint, which requires one or an explicit "decorative" choice, and on the editor's insert step |
| **Long-Term Impact** | The subset can grow by decision. The parsed tree makes migration to another format possible. |

**Editor and renderer note (part of TD-023).** The admin editor is a plain accessible text area with a formatting toolbar and a preview that uses the public renderer. A full editing framework was considered and rejected: it adds weight to an admin-only area, introduces its own accessibility work, and is unnecessary for the content in scope. The Markdown parsing is done with one widely used parsing ecosystem on both sides. The renderer builds the page from the parsed tree and does not insert raw markup into the page.

**Contract consequences.** Section 14, C-4 lists the updates to `API_DESIGN.md` and `DATABASE_DESIGN.md`.

#### TD-024 — Client routing: React Router

| Field | Detail |
| --- | --- |
| **Decision** | Use React Router for client routing, with its data-router features for lazily loaded routes and for blocking navigation when a form has unsaved changes |
| **Context** | Distinct pages with their own addresses, a guarded admin area loaded on demand, and the unsaved-changes requirement (FR-ADMIN-GEN-002). React Router is not in the approved technology context, and a router is required |
| **Alternatives Considered** | TanStack Router, Wouter, a hand-built router |
| **Selected Option** | React Router |
| **Reason for Selection** | The most widely used router. Supports lazy route loading, guards, and navigation blocking directly. It needs no change to the approved stack |
| **Why Alternatives Were Rejected** | TanStack Router has stronger route typing, but a smaller ecosystem and a heavier learning cost. Wouter is small, but has limited blocking and data features. A hand-built router would reproduce those features by hand |
| **Trade-offs** | Larger than minimal routers. Its API has changed across major versions, so the installed version's documentation must be used |
| **Long-Term Impact** | Route definitions are in one place. If server rendering is ever adopted, the router supports it |

#### TD-025 — Accessible UI primitives

| Field | Detail |
| --- | --- |
| **Decision** | Use a headless accessible primitive library for dialogs, menus, and notifications, styled with the project's own tokens. Radix primitives are selected, with React Aria Components as the substitute if maintenance status disappoints at verification |
| **Context** | FR-A11Y requires keyboard access, visible focus, and correct dialog behavior. A confirmation dialog is used for every removal (BR-009). Focus trapping and screen-reader behavior are easy to get wrong |
| **Alternatives Considered** | Building each from scratch. The browser's native dialog element. A full component kit (for example, Material UI, Chakra). Headless UI. React Aria Components |
| **Selected Option** | Radix primitives, styled in-house |
| **Reason for Selection** | Behavior and accessibility come from tested primitives. Styling remains ours, so Tailwind tokens control the look. Dependence is limited to a few components |
| **Why Alternatives Were Rejected** | Building from scratch risks accessibility defects. A full kit imposes its look and conflicts with the token approach. The native dialog element is a reasonable option, but behavior varies and covers only dialogs. React Aria Components is strong, but has a larger API surface for the few components needed |
| **Trade-offs** | A dependency whose maintenance must be verified. Some components need extra styling work |
| **Long-Term Impact** | Components are wrapped in shared UI, so replacing the primitive library touches one layer |

#### TD-026 — Password hashing: Argon2id

| Field | Detail |
| --- | --- |
| **Decision** | Protect the Admin password with Argon2id, using parameters that meet current published guidance and are tuned to take a few hundred milliseconds on the production host. A password is never stored, logged, or returned |
| **Context** | `ARCHITECTURE_DESIGN.md` SA-9 requires a slow, adaptive method and left the choice here. Password length is validated before hashing (FR-VAL-013) |
| **Alternatives Considered** | bcrypt, scrypt, PBKDF2 |
| **Selected Option** | Argon2id, through a maintained library |
| **Reason for Selection** | It is the currently recommended algorithm. It resists both CPU and memory attacks. With one account and infrequent sign-ins, its cost is irrelevant to performance |
| **Why Alternatives Were Rejected** | bcrypt is acceptable but older, with a length limit. scrypt is sound and built into Node, but its parameters are harder to choose well. PBKDF2 is weaker against specialized hardware |
| **Trade-offs** | Libraries use native code, which must build on the hosting platform. If a native build is a problem, scrypt from Node's standard library is the documented fallback, and this document is updated |
| **Long-Term Impact** | Stored password data should carry its parameters so they can be raised later, and rehashed at the next sign-in |
| **Library (M4.3)** | `argon2` 0.45.2, MIT licence, the Node binding to the Argon2 reference implementation (repository `ranisalt/node-argon2`). Checked on 2026-12-01 against the npm registry: 0.45.0 and 0.45.1 were published in July 2026, 0.45.2 on 2026-11-03, the registry entry was last modified on 2026-11-25, and a 1.0.0 beta was published on 2026-11-24. It is maintained. It is acceptable because it is MIT licensed, actively released, supports Node 16.17 and later, and is small: its own dependencies are `@phc/format`, `node-addon-api`, `node-gyp-build`, and `cross-env`. The stable 0.x line is used and the 1.0 release is to be reviewed when it is stable. `@node-rs/argon2` 2.2.2 (published 2026-10-06) is also maintained and is the second candidate if this library ever has to be replaced |
| **Build result (M4.3)** | On the development machine (Node 22.23.5, Linux x64) the package installed with the prebuilt binary it ships for Linux x64. To prove the host build too, the prebuilt binaries were removed from a copy and the library was compiled from its C sources with `node-gyp` 13.1.0, GCC 13.3.0, and Python 3.12.3. The build succeeded, the binding loaded, and a hash verified. The Node headers came from the local Node installation, because the sandbox could not download them from nodejs.org. The production build is verified in M6.4: the deploy build must install the package on the host, from the prebuilt binary or by compiling it, or apply the fallback below |
| **Parameters (M4.3)** | Argon2id, version 19 (0x13), memory 65536 KiB (64 MiB), 3 passes, 4 lanes, 16-byte random salt, 32-byte hash. These follow RFC 9106 Section 4, the memory-constrained recommendation, and are above the OWASP Password Storage Cheat Sheet minimum for Argon2id (19 MiB, 2 passes, 1 lane) in every dimension. They are constants in `server/src/utils/password-protection.ts`. The stored value is the standard encoded form `$argon2id$v=19$m=65536,t=3,p=4$<salt>$<hash>`, so it holds the algorithm, version, memory cost, time cost, parallelism, salt, and hash. A hash made with weaker values in any dimension is reported by `passwordNeedsRehash`, and the sign-in flow (M5.2) replaces it after a correct password |
| **Policy (M4.3)** | At least 12 characters (FR-VAL-013), counted as characters, with no trimming. The length is checked before any hashing. A new password must differ from the current one: it is compared by verifying it against the stored hash of the current password, in constant time, and never as text. A password that is too short is reported as `PASSWORD_TOO_WEAK` even if it equals the current one. No maximum length is enforced here: the request size limits apply |
| **Timing record (M4.3)** | Measured on 2026-12-01 through the built module, 20 runs after one warm-up. Machine: virtual machine, Intel Xeon at 2.10 GHz, 1 virtual CPU, about 4 GB memory, Ubuntu 24.04.5, Linux x64. Node v22.23.5 (the project pins Node 24). `argon2` 0.45.2. Hashing: minimum 178 ms, median 189 ms, 95th percentile 213 ms, maximum 232 ms. Verification: minimum 173 ms, median 187 ms, 95th percentile 208 ms, maximum 209 ms. For comparison, with 7 runs each: the OWASP minimum (19 MiB, 2 passes, 1 lane) had a median of 33 ms, and 64 MiB with 3 passes and 1 lane had a median of 181 ms. The target is a few hundred milliseconds on the production host. This machine is at the low end of that, so M6.4 measures the production host and raises the number of passes if it is faster. The measurement can be repeated with the command in `IMPLEMENTATION_ROADMAP.md` Milestone 4.3 |
| **Fallback (M4.3)** | If the native build fails on the hosting platform and cannot be fixed, the fallback is scrypt from Node's standard library (`crypto.scrypt`), with at least the OWASP minimum for scrypt: cost 2^17, block size 8, parallelism 1. Node limits scrypt memory to 32 MiB unless `maxmem` is raised, and these values need 128 MiB (128 x 2^17 x 8 bytes), so `maxmem` must be set above that. It is acceptable because OWASP lists it as the alternative when Argon2id is not available, it is memory-hard, and it needs no native build. It is used only after a deliberate decision by the owner, taken when the build check in M6.4 fails, and never at run time. The algorithm is not changed silently: `verifyPassword` accepts only Argon2id hashes and treats any other stored value as a failed check, and `passwordNeedsRehash` reports any other value as needing a rehash. Switching is therefore a code change, with the stored form recorded as `$scrypt$ln=17,r=8,p=1$<salt>$<hash>`, and this document is updated in the same change. When the Argon2id library builds again, scrypt hashes are replaced by Argon2id hashes at the next correct sign-in. With one account, resetting the password through the operations tool (M4.4) is the other way to move to a new algorithm |

#### TD-027 — Rate limiting: tool and values

| Field | Detail |
| --- | --- |
| **Decision** | Use an in-memory rate limiter in the middleware pipeline, with the values below, and trust the hosting platform's forwarded client address for a configured number of proxy steps |
| **Context** | `API_DESIGN.md` Section 15 left the values to this phase (OI-4). ADR-16 accepts in-memory state for one server instance. Limits apply per client |
| **Alternatives Considered** | A shared store (such as Redis) for limits. Limits at a separate gateway or the hosting platform alone. A heavier rate-limiting library |
| **Selected Option** | A small, widely used in-memory limiter. Values: public reads 120 per minute. Contact submission 5 per hour. Sign-in 10 attempts per 15 minutes per client, and in addition an account block of 15 minutes after 5 consecutive failures. Session renewal 20 per 15 minutes. Admin endpoints 120 per minute. Image upload 20 per 10 minutes. Duplicate-message window 60 seconds |
| **Reason for Selection** | In-memory counters need no new service. The values are generous for real use by one Admin and a modest audience, and strict where abuse is likely |
| **Why Alternatives Were Rejected** | A shared store adds a service and cost for a single instance. Platform-only limits cannot differ per route or protect the account-level block |
| **Trade-offs** | Counters reset when the server restarts, and are per instance. If more than one instance runs, a shared store is required first. A wrong proxy setting would make limits apply to the platform's address and not to the visitor, so it is a launch check |
| **Long-Term Impact** | Values are configuration, tuned from logs. Moving to a shared store is contained within one middleware |
| **Amendment (M5.2)** | **Account block.** 5 consecutive failed sign-ins set a block of 15 minutes. The values are constants in `users.service.ts` (`SIGN_IN_ATTEMPT_LIMITS`) and not environment settings, so no setting can weaken them by mistake. The attempt that reaches the limit still answers `INVALID_CREDENTIALS`. The next attempt inside the block answers `429 SIGN_IN_TEMPORARILY_BLOCKED` with the time left, without checking the password and without counting. The count is kept when the block ends, so one more failure blocks again at once. A success clears the count and the block. **Client limit.** The sign-in limit (10 per 15 minutes per client) is attached to the route before validation, so it counts every attempt, including unknown emails, successes, and requests that fail validation. **Equal timing.** An unknown email is checked against a stand-in Argon2id hash made with the current parameters. The server makes it at startup (`prepareSignIn`), before it listens, so no request pays for it. A service that never signs in, such as the operations tool's, never makes it. A write that only a known account causes (the failed count) is not equalized and is small next to the hash check. **Hash upgrade.** A correct password with a hash made with weaker parameters (TD-026) is stored again with the current ones, only if the stored hash is still the one that was verified, so a concurrent reset is never undone. **Logging.** `sign_in_succeeded`, `sign_in_failed` (the same entry for an unknown email and a wrong password), and `sign_in_blocked` (when the block is set and for each refused attempt). No entry carries an email, a password, a hash, or a credential |
| **Amendment (M5.3)** | **Renewal limit.** The renewal limit (20 per 15 minutes per client) is attached to `POST /api/v1/auth/refresh` as the first layer of the route, before the cross-site check and before the renewal credential is read, so it counts every request to the endpoint, including refused and cross-origin ones. Its counters are its own: they do not add to the auth group's limit. A reached limit is the standard `429 TOO_MANY_REQUESTS` with `Retry-After` and one `rate_limit_triggered` entry for the group `renewal` |
| **Amendment (M5.4)** | **Password-change limit.** `PUT /api/v1/auth/password` (AUTH-05) has its own limit: **5 per 15 minutes per client** (`RATE_LIMIT_PASSWORD_MAX`, `RATE_LIMIT_PASSWORD_WINDOW_SECONDS`, defaults 5 and 900). The endpoint verifies the current password, so a stolen session could use it to guess the password; the limit is stricter than sign-in's per-attempt budget because the Admin changes the password rarely. It is the first layer of the route, before the session check, so it counts every request to the endpoint, including refused, unauthenticated and cross-origin ones, and it has counters of its own (group `password` in the `rate_limit_triggered` entry). Sign-out (AUTH-03) has no limit of its own: it is counted by the auth group's limit (the admin values) like every auth route, and it cannot be used to guess anything. The account block of M5.2 is not extended to a wrong current password in AUTH-05 (see Risks in `IMPLEMENTATION_ROADMAP.md` M5.4) |

#### TD-028 — Logging: structured logs and retention

| Field | Detail |
| --- | --- |
| **Decision** | Write structured JSON logs to standard output using Pino, with request identifiers, with sensitive fields redacted by rule, and keep them for at least 30 days where the platform allows |
| **Context** | `ARCHITECTURE_DESIGN.md` Section 15. Logs are the audit trail (ADR-17) and must contain no personal data |
| **Alternatives Considered** | Winston, Bunyan, console output, a hosted logging service |
| **Selected Option** | Pino with an HTTP request logging companion, and a redaction list covering credentials, cookies, message content, sender details, and article bodies |
| **Reason for Selection** | Fast, structured output with built-in redaction. Standard output fits platform log collection. No extra service |
| **Why Alternatives Were Rejected** | Winston is flexible, but heavier and slower. Console output is unstructured. A hosted logging service adds a dependency, cost, and a third party that would receive logs |
| **Trade-offs** | Retention and search depend on the platform's log features, which vary. Redaction is only as good as its list, so tests of it belong in Delivery |
| **Long-Term Impact** | Logs can be shipped to any collector later without code changes |

#### TD-029 — Security headers, content security policy, and cross-origin stance

| Field | Detail |
| --- | --- |
| **Decision** | Apply a standard hardened set of security headers with a maintained helper library. Use a strict content security policy: same-origin scripts and styles, no inline scripts, images from this site and the media service only, no framing. Do not enable cross-origin resource sharing. Require encrypted connections and tell browsers to remember it |
| **Context** | One origin serves everything (ADR-03), so no cross-origin access is needed. Article content and visitor messages are untrusted text (S-5) |
| **Alternatives Considered** | Selected headers by hand. A permissive policy. Cross-origin sharing for a separately hosted client |
| **Selected Option** | A maintained header library with a custom policy. Any relaxation is recorded as an exception with a reason |
| **Reason for Selection** | A strict policy limits the damage of any missed cross-site scripting flaw. No cross-origin sharing removes a class of misconfiguration. A library keeps the set current |
| **Why Alternatives Were Rejected** | Hand-built headers go stale. A permissive policy defeats its purpose. Cross-origin access exists only for a split deployment, which ADR-03 rejects |
| **Trade-offs** | A strict policy can block legitimate additions, such as third-party embeds or analytics, which must then be justified one by one. Fonts and images must come from allowed places (TD-044) |
| **Long-Term Impact** | New third-party features, such as analytics or embeds, are deliberately gated by the policy |

#### TD-030 — Cross-site request protection details

| Field | Detail |
| --- | --- |
| **Decision** | Refuse any request that changes data on a cookie-authenticated route unless its stated origin matches this site, and, where the browser supplies it, its fetch-site indicator says same-origin. Require a JSON or multipart content type. Do not require any token or special header from clients |
| **Context** | ADR-12 chose same-site cookies plus origin verification, closing `API_DESIGN.md` K-10 |
| **Alternatives Considered** | A per-session token sent in a header. A double-submit cookie. Same-site cookies alone |
| **Selected Option** | Three independent layers: same-site cookies (TD-016), origin and fetch-site checks, and content-type restrictions. A failed check returns `403 FORBIDDEN` |
| **Reason for Selection** | Each layer stops cross-site requests alone, and none needs client changes or a contract change. It needs no token storage or rotation |
| **Why Alternatives Were Rejected** | Token schemes add a contract element and client plumbing. Cookies alone leave no second layer |
| **Trade-offs** | Relies on modern browsers sending the checked headers, consistent with TD-045. A request without an origin is refused, which affects non-browser clients, of which there are none |
| **Long-Term Impact** | If the client is ever hosted separately, this must be replaced by a token scheme, and `API_DESIGN.md` updated |
| **Amendment (M5.3)** | **Where it is attached.** The check is built once (M2.4) and attached in two ways, never duplicated. The admin route group has it after the session check, so every data-changing request under `/admin` is checked without any route attaching it. Session renewal (`POST /auth/refresh`) attaches it on its route, after its rate limit, because it changes the session and is carried by a cookie. Sign-in is public and is not checked (the contract gives it no `403`, and its cookies are `SameSite=Strict`). Sign-out and password change attach it when they are built (M5.4). **Order.** Session check, then origin check (ARCHITECTURE_DESIGN.md Section 7.3): a cross-origin write with no session is `401`, and one with a valid session is `403 FORBIDDEN`. **Contract.** `API_DESIGN.md` lists `403 FORBIDDEN` for AUTH-02, which the catalog lacked |
| **Amendment (M5.4)** | **Sign-out and password change.** Both attach the check on their own routes in the auth group, as renewal does: `POST /auth/logout` (check only, because it answers `204` with or without a session) and `PUT /auth/password` (limit, session check, then this check, then validation, the order of `ARCHITECTURE_DESIGN.md` Section 7.3). A refusal is `403 FORBIDDEN`, writes nothing, and clears no cookie. `API_DESIGN.md` lists `403 FORBIDDEN` for AUTH-03, which the catalog lacked, as it did for AUTH-02 |

#### TD-031 — Image upload handling and processing policy

| Field | Detail |
| --- | --- |
| **Decision** | Accept one image per request through a standard multipart parser, hold it in memory within the 5 MB limit, check its real type from its content, and reject it if it is not JPEG, PNG, or WebP. At the media service, limit the longest side on upload, optimize format and quality on delivery, and strip embedded metadata, including location data |
| **Context** | ADR-13 sends uploads through the API. FR-VAL-011 sets the types and size. Data minimization (P-7) |
| **Alternatives Considered** | Streaming directly to the media service. Disk buffering. Trusting file extensions. Direct browser-to-vendor uploads |
| **Selected Option** | A widely used multipart parser with memory storage and hard limits, plus content-based type detection. Maximum dimension on upload: 2400 pixels on the longest side. Automatic format and quality on delivery. Metadata removed |
| **Reason for Selection** | With one uploader and a 5 MB cap, memory buffering is simple and safe. Content checks stop disguised files. Dimension limits and automatic optimization cut transfer sizes with no change to the contract. Removing location metadata prevents accidental disclosure |
| **Why Alternatives Were Rejected** | Streaming saves memory that is not scarce here. Disk buffering leaves files on the server. Extensions are trivially wrong. Direct uploads were rejected in ADR-13 |
| **Trade-offs** | Memory use rises with concurrent uploads, bounded by the upload rate limit. Vendor behavior regarding metadata and optimization must be verified, since it affects privacy |
| **Long-Term Impact** | Responsive image sizes are a possible later improvement. The contract guarantees only an address, so they are not assumed |

#### TD-032 — Media organization and cleanup

| Field | Detail |
| --- | --- |
| **Decision** | Store each record's images in a destination named for that record, so that all of a record's images can be found and deleted together. After a removal or replacement, delete the old image with a few bounded retries after the response, and log any failure with the asset reference. Provide a cleanup action in the operations tool (TD-034) that finds stored images with no matching record |
| **Context** | `ARCHITECTURE_DESIGN.md` Section 13 and A-16. FR-MEDIA-005 requires removed images to stop being public. `DATABASE_DESIGN.md` needs every image of a record to be listable |
| **Alternatives Considered** | One flat destination, with deletion by individual reference only. A scheduled background job. A tracking list of assets in the database |
| **Selected Option** | Per-record destinations, post-response retries, and an owner-run cleanup action |
| **Reason for Selection** | Deleting by destination removes everything, including body images that were uploaded and never used. No new data or background process is needed |
| **Why Alternatives Were Rejected** | A flat destination needs exact tracking. A scheduled job is a new runtime concern (`ARCHITECTURE_DESIGN.md` Section 22). A tracking list is a data model change |
| **Trade-offs** | A failed deletion may leave a file reachable by direct address until cleanup, so FR-MEDIA-005 is met by the record ceasing to show it, not by guaranteed immediate deletion. This remains the gap described in A-16. Cleanup depends on the owner running it |
| **Long-Term Impact** | A scheduled cleanup is the natural next step if the gap matters, and appears in Section 9 |

#### TD-033 — Database indexes and uniqueness enforcement

| Field | Detail |
| --- | --- |
| **Decision** | Define indexes for the access patterns in `ARCHITECTURE_DESIGN.md` Section 17.3, and enforce uniqueness in the data layer using unique indexes |
| **Context** | `DATABASE_DESIGN.md` Section 14 and DV-008 to DV-011 left index choices to this phase. Constraints must hold under simultaneous requests |
| **Alternatives Considered** | Application-level checks only. An extra normalized key field for case-insensitive uniqueness. No indexes at this volume |
| **Selected Option** | See the table below. Case-insensitive uniqueness uses a unique index with a case-insensitive comparison rule. No extra fields are added to any entity |
| **Reason for Selection** | Application checks cannot prevent races between two requests. A comparison rule avoids storing a duplicate lowercase copy of data, which breaks the no-duplication principle (P-3). Indexes on the listed patterns are cheap at this volume and make behavior predictable |
| **Why Alternatives Were Rejected** | Application-only checks are unsafe. A normalized key would duplicate data. Omitting indexes risks slow lists as data grows and gives no uniqueness |
| **Trade-offs** | Queries that rely on the case-insensitive rule must use the same rule to use the index. A few more indexes to maintain |
| **Long-Term Impact** | Index needs are reviewed when a new access pattern appears |
| **Amendment (M4.1)** | **Index readiness.** Unique indexes are what enforce uniqueness, so the server does not accept a request before they exist. After the connection opens, startup builds the indexes of every registered model and waits for them. If any index cannot be built, for example a unique index over data that already holds duplicates, startup fails and the server does not listen. The log names the model and the kind of failure, never a stored value. Models register when their files are imported, which happens before the startup hooks run. A change that builds indexes in the background, or an index sync that drops indexes, needs a new amendment |
| **Amendment (M4.2)** | **User email.** The unique index on `User.email` uses the same case-insensitive comparison rule as Skill, and the lookup by email uses the rule too, so `Owner@Example.com` and `owner@example.com` are one address and the stored text is kept as given, apart from trimming (DV-019). **Optional values.** An optional text field holds a value or nothing. An empty or blank value is rejected, and `null` removes the value, so no record holds an empty optional text (DV-018) |

| Entity | Index Purpose | Unique |
| --- | --- | --- |
| User | Sign-in identifier (email) | Yes |
| Project | Public address name | Yes |
| Project | Status with featured flag and first publication time, for the public list | No |
| Blog | Public address name | Yes |
| Blog | Status with first publication time, for the public list | No |
| Skill | Name within category, compared without regard to letter case | Yes |
| Experience | Start date | No |
| Education | Start date | No |
| Certification | Issue date | No |
| Message | Status with time received, for the filtered list | No |
| Message | Time received, for the full list | No |
| Message | Sender email with time received, for the duplicate window | No |
| Setting | Single record, enforced by its fixed identifier (TD-034) | Yes |

#### TD-034 — Fixed identifiers for single-record entities, and the operations tool

| Field | Detail |
| --- | --- |
| **Decision** | Give the single User and the single Setting record fixed, system-assigned identifiers, so a second record cannot exist. Provide a one-time operations tool, run by the owner outside the product, to create both records, reset the Admin password, and clean up media (TD-032). The tool refuses to create a second User or Setting, takes the password without displaying it, and never uses default credentials |
| **Context** | DV-010 and DV-011 require exactly one User and one Setting. `DATABASE_DESIGN.md` leaves creation to a later phase, and D-5 assumes that a lost password is handled outside the product. `ARCHITECTURE_DESIGN.md` Section 9.8 called for a one-time setup procedure |
| **Alternatives Considered** | A public setup page. An administrator created from environment values at startup. A manual database edit. A constant-valued field with a unique index |
| **Selected Option** | A command-line operations tool in the server area, run where the server's configuration is available |
| **Reason for Selection** | A fixed identifier enforces "exactly one" with no new field. A tool run by the owner has no network exposure and no unprotected window |
| **Why Alternatives Were Rejected** | A setup page is open to anyone until used. Startup creation leaves credentials in configuration. Manual edits are error-prone and skip the password hashing rules. A constant-valued field adds data that exists only to enforce a rule |
| **Trade-offs** | Needs the owner's access to the server environment. The fixed identifier is an interpretation of "generated when the record is created" (Section 14, C-6). Resetting the password through the tool depends on the owner keeping that access |
| **Long-Term Impact** | The tool also makes disaster recovery and moving between environments straightforward. It is not a product feature and appears in no requirement |
| **Amendment (M4.2)** | **The identifiers.** The one User has the identifier `000000000000000000000001` and the one Setting `000000000000000000000002`, both of the same type as every other identifier. **Enforcement.** The schema assigns the value, rejects any other value, and does not allow it to change. A record with the same value is stopped by the unique index of the identifier, which every collection has, so two simultaneous creations cannot both succeed. A raw write with a different identifier would skip the schema, which is why the operations tool is the only creator. **Result.** The data layer reports a second record as a duplicate key failure, which becomes an `InternalError` because no client can cause it (`API_DESIGN.md` Section 13.2). **Repositories.** User and Setting each have one repository with no identifier parameters, because only one record exists. The password field is left out of every query and of every returned record, and only the authentication lookup asks for it. The session validity moment only moves forward |
| **Amendment (M4.4)** | **Placement.** The tool is three files beside the process entry, with no new folder or layer: `server/src/ops.ts` (the entry, like `index.ts`), `server/src/operations-tool.ts` (the commands), and `server/src/terminal-prompts.ts` (the prompts). Its rules are in services, as Section 7.4 of `ARCHITECTURE_DESIGN.md` requires: `users.service.ts` holds `createOwner` and `resetPassword` and calls `settings.service.ts`, and the repositories gained `read` (User) and `validateNew` (both). **Input.** Passwords are read key by key from a terminal in raw mode, so nothing is echoed, and input that is not a terminal is refused, because a piped password has already been through a command line. Any argument after the command name is refused without being repeated. Each password is typed twice. **Writes.** No transaction exists (ADR-24), so creation checks every field of both records first and writes the Setting and then the User, so an account never exists without its settings. Reset writes the new password, then the session validity moment (taken after the password is stored), then clears the counters and the block, so the failure that matters most, old sessions surviving, can only come from the middle step, and it is reported with the instruction to run the reset again. **Audit.** `owner_created` and `password_reset` are security events with the source `operations_tool`. A refusal is logged as `operation_refused` and a failure as `operation_failed`, and none of them carries an email, a password, or a hash. **Exit codes** are listed in `README.md` and in `EXIT_CODES` in the code. Nothing here adds an endpoint (N-10, C-20) | |

#### TD-035 — Public address generation

| Field | Detail |
| --- | --- |
| **Decision** | Generate `publicAddressName` with a small in-house routine: normalize the title, convert accented Latin letters to plain forms, lower-case, replace everything else with single hyphens, trim hyphens, and limit to 80 characters. On collision, append a short counter. Regenerate on title change until first publication, then fix it |
| **Context** | FR-PROJECT-007, FR-BLOG-005, FR-SEO-005, and BR-008. Titles are in English (`SCOPE.md` assumptions) |
| **Alternatives Considered** | A third-party slug library. Random or identifier-based addresses. Letting the Admin type the address |
| **Selected Option** | The in-house routine |
| **Reason for Selection** | The rules are few and fixed. A dependency is not justified for them (DP-10). Readable addresses satisfy FR-SEO-005 |
| **Why Alternatives Were Rejected** | A library adds supply-chain exposure for little code. Identifier addresses are not readable. Typed addresses add a field and a validation surface that no requirement asks for |
| **Trade-offs** | Titles that contain no Latin letters would produce empty results, so a fallback (the record's type plus a counter) is needed. This is acceptable for English content |
| **Long-Term Impact** | Multi-language support would require revisiting the routine |

#### TD-036 — Web Delivery: page metadata, not-found statuses, crawler rules

| Field | Detail |
| --- | --- |
| **Decision** | For each public page request, the server takes the built page shell, fills in the title, description, canonical address, and sharing image for that page from public data, with every inserted value escaped, and returns it. For project and article addresses, it checks that the record is published and returns a not-found status if not. For unknown addresses, it returns a not-found status. Admin pages are served with no-index markers. API responses carry a no-index header. Public crawler rules allow public pages and do not mention the admin address. A sitemap of published pages is included by default, pending owner confirmation |
| **Context** | ADR-14 and `API_DESIGN.md` K-11. FR-SEO-001 to 008, FR-SITE-004, and FR-AUTH-008 |
| **Alternatives Considered** | Client-only metadata. Full server rendering. Pre-rendering at build time. A pre-rendering service |
| **Selected Option** | Template filling at request time, using services directly (no calls to the server's own API) |
| **Reason for Selection** | Sharing previews and correct not-found statuses need the right first response, not client rendering. Content is published at any time, so build-time pre-rendering would need a rebuild on each publish. Full rendering and rendering services are heavier than the need |
| **Why Alternatives Were Rejected** | Client-only metadata fails sharing previews and returns success statuses for missing pages. Full rendering moves toward the framework option rejected in TD-002. Build-time pre-rendering cannot follow publishing. A rendering service adds a third party |
| **Trade-offs** | The server holds a list of public page patterns that mirrors the client's routes, so the two can drift. Page content itself is still client-rendered, so some crawlers may index it less completely than metadata. Values inserted into the page must be escaped without exception |
| **Long-Term Impact** | If indexing proves poor, server rendering is added at this boundary. The sitemap, if declined by the owner, is removed without other effect |

#### TD-037 — HTTP caching policy

| Field | Detail |
| --- | --- |
| **Decision** | Apply the cache rules below |
| **Context** | BR-006 requires changes to appear on the next load. `API_DESIGN.md` Section 8.9 forbids stale reuse. ADR-15 rules out a server-side cache |
| **Alternatives Considered** | Time-based caching of public responses. A server-side cache. No caching headers |
| **Selected Option** | See the table below |
| **Reason for Selection** | Revalidation keeps freshness and still saves transfer when nothing changed. Fingerprinted files can be cached indefinitely, because their names change when content changes |
| **Why Alternatives Were Rejected** | Time-based caching shows stale content. A server cache adds a staleness risk to solve a load problem that does not exist |
| **Trade-offs** | Every public view causes a cheap validation request. Acceptable at this scale |
| **Long-Term Impact** | A CDN could be added later without changing these rules, since they are expressed as standard cache rules |

| Response | Rule |
| --- | --- |
| Page shell | Always revalidated |
| Fingerprinted client files | Cached for a year, never revalidated |
| Public API reads | Revalidated on each use, with a validator so unchanged data is not resent |
| Admin and authentication responses | Never cached |
| Images at the media service | Cached by the vendor's delivery network |

#### TD-038 — Package manager and dependency policy

| Field | Detail |
| --- | --- |
| **Decision** | Use npm, with an independent package definition and lockfile in each area. Install from the lockfile only. Keep dependencies few. Review updates on a regular schedule. Check security advisories when updating |
| **Context** | Two areas with no shared packages (TD-001). A solo developer. Supply-chain risk is real for any project with many packages |
| **Alternatives Considered** | pnpm, Yarn, a workspace setup |
| **Selected Option** | npm in each area |
| **Reason for Selection** | It ships with Node, so there is nothing more to install, and it is well supported by hosting platforms. Without shared code, workspace features add nothing |
| **Why Alternatives Were Rejected** | pnpm and Yarn are good, but their advantages (disk use, workspaces) do not apply here |
| **Trade-offs** | Slower installs than some alternatives. Dependency hoisting is looser |
| **Long-Term Impact** | Policy for new dependencies: it must meet a stated requirement, be widely used and maintained, and not replace a few lines of code. Each addition is noted in this document |

##### Dependency and setup log (TD-038)

Each package is recorded here when it is first installed. Versions were verified against the npm registry on **2026-10-26**, and each area was installed from its lockfile, linted, type checked, tested, built, and run on **Node 24.22.1** (the line pinned by `.nvmrc`).

**Repository tooling (M1.4)**

| Package | Version | Reason |
| --- | --- | --- |
| `prettier` | 3.9.10 | Formatting for the whole repository (TD-039) |
| `husky` | 9.1.7 | Runs the pre-commit and pre-push hooks |
| `lint-staged` | 17.6.0 | Formats and lints only the staged files |

**Client**

| Package | Version | Milestone | Reason |
| --- | --- | --- | --- |
| `react`, `react-dom` | 19.3.1 | M1.2 | The approved UI library (TD-002) |
| `vite` | 8.3.5 | M1.2 | The approved build tool |
| `@vitejs/plugin-react` | 6.1.2 | M1.2 | React support in Vite |
| `typescript` | 6.0.3 | M1.2 | Strict type checking. The newest version typescript-eslint supports |
| `@types/react`, `@types/react-dom` | 19.3.0 | M1.2 | Types for React |
| `@types/node` | 24.19.2 | M1.2 | Types for `vite.config.ts`. Matches the pinned Node line |
| `eslint`, `@eslint/js` | 10.13.0, 10.0.1 | M1.4 | Linting. ESLint 9 is no longer supported, so version 10 is used |
| `typescript-eslint` | 8.72.0 | M1.4 | TypeScript lint rules |
| `eslint-plugin-jsx-a11y` | 6.10.2 | M1.4 | Accessibility rules (FR-A11Y). Its published ESLint peer range stops at 9, so `overrides` in `client/package.json` accepts ESLint 10. Rule detection was proven on ESLint 10 |
| `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh` | 7.1.1, 0.5.7 | M1.4 | React rules from the Vite template, kept because they catch real defects |
| `globals` | 17.13.0 | M1.4 | Browser globals for lint |
| `eslint-plugin-boundaries` | 7.3.0 | M1.5 | Layer and feature dependency rules (TD-049) |
| `eslint-import-resolver-typescript` | 4.4.5 | M1.5 | Lets the boundary rules resolve `@/` imports |
| `vitest`, `@vitest/coverage-v8` | 5.0.5 | M1.4 | Test runner and coverage (TD-048) |
| `jsdom` | 30.1.3 | M1.4 | Browser environment for component tests |
| `@testing-library/react`, `@testing-library/jest-dom` | 16.3.3, 7.0.1 | M1.4 | Component tests and matchers |
| `jest-axe`, `@types/jest-axe` | 11.0.0, 3.5.9 | M1.4 | Accessibility assertions. jest-axe publishes no types of its own |

**Server**

| Package | Version | Milestone | Reason |
| --- | --- | --- | --- |
| `express` | 5.3.0 | M1.3 | The approved HTTP framework, current major (TD-012) |
| `@types/express` | 5.0.6 | M1.3 | Types for Express |
| `typescript` | 6.0.3 | M1.3 | Compiles the server to `dist/`. Same version as the client |
| `tsx` | 4.23.15 | M1.3 | Runs TypeScript directly in development |
| `nodemon` | 3.1.14 | M1.3 | Restarts the server when source files change |
| `@types/node` | 24.19.2 | M1.3 | Types for Node. Matches the pinned Node line |
| `eslint`, `@eslint/js`, `typescript-eslint`, `globals` | as client | M1.4 | Linting with TypeScript rules |
| `eslint-plugin-boundaries`, `eslint-import-resolver-typescript` | as client | M1.5 | Server layer rules (TD-049) |
| `vitest`, `@vitest/coverage-v8` | 5.0.5 | M1.4 | Test runner and coverage (TD-048) |
| `mongoose` | `^9.0.0` (range only) | M4.1 | The approved data library (TD-014). **Not yet verified:** the installed version, the MongoDB versions its driver supports, and Node 24 support. Confirm after `npm install`, then replace this row's range with the installed version and the date |
| `mongodb-memory-server` | `^10.1.4` (range only) | M4.1 | Starts a real MongoDB server for tests (TD-048). The test server version is pinned in `server/package.json` at `config.mongodbMemoryServer.version` (8.0.4), read by the test harness and by the install step. **Not yet verified:** that this version exists for the build platform, and that it matches the hosted database's version. Confirm both, and record the date |

**Records and notes**

- **Server module system:** ES modules (`"type": "module"`, TypeScript `module` and `moduleResolution` set to `NodeNext`). Relative imports in source include the `.js` extension, and the compiled server starts with `node dist/index.js`. The `#` aliases resolve to `src` through the `source` condition in development and tests, and to `dist` at runtime.
- **Node version:** both areas and the repository root declare `"engines": { "node": ">=24 <25" }`, matching `.nvmrc` (TD-011). The pin moves forward when the owner decides to adopt the next Active LTS line, and `.nvmrc`, the three `engines` fields, and both `@types/node` ranges change together.
- **Deferred installs:** Supertest and Playwright are chosen in TD-048 and installed when first needed. `@testing-library/user-event` is installed with the first interaction test.
- **Versions behind the latest major:** none known at the verification date. TypeScript 7 exists but typescript-eslint 8.72 supports TypeScript below 6.1, so both areas stay on 6.0.
- **Continuous integration (M6.1):** `.github/workflows/ci.yml` runs the client and server checks and a dependency advisory report on every pull request to `main` and every push to `main`. Decisions: (1) The Node version is read from `.nvmrc` and nothing in the workflow names a version. (2) Installs use `npm ci` from the lockfiles, the root first, because Prettier is installed only at the root. (3) Only npm's download cache and the downloaded MongoDB server files are cached, never `node_modules`. (4) The server tests keep their harness (`mongodb-memory-server`, TD-048) and no database service is added, so CI and local runs use the same code path and the same pinned version. (5) The advisory job reports through the job log and summary and does not block, because advisory data changes without a change to the repository. Making it blocking is a one-step change, described in the README. (6) The third-party actions (`actions/checkout`, `actions/setup-node`, `actions/cache`) are pinned to full commit hashes, with the version in a comment, and are updated by hand with the other dependencies. (7) The workflow has read-only repository access and uses no secret.

#### TD-039 — Code quality tooling

| Field | Detail |
| --- | --- |
| **Decision** | Use the TypeScript compiler in strict mode, ESLint with TypeScript rules and, on the client, accessibility rules, and Prettier for formatting. Add lint rules that enforce the layer and feature dependency rules of the architecture. Run these checks locally before each commit |
| **Context** | The architecture's dependency rules (`ARCHITECTURE_DESIGN.md` Sections 6.1 and 7.4) are only valuable if they are enforced. FR-A11Y applies to every component |
| **Alternatives Considered** | Reviews only. A different linter. No formatting standard |
| **Selected Option** | The tools above, with the layer rules written as import restrictions |
| **Reason for Selection** | Automatic checks keep structure from drifting, for a solo developer with no reviewer. Accessibility rules catch common faults early |
| **Why Alternatives Were Rejected** | Reviews alone depend on memory. Skipping formatting standards invites noise in changes |
| **Trade-offs** | Setup effort, and occasional rules that need justified exceptions |
| **Long-Term Impact** | Rules can be tightened as patterns settle. Continuous integration, which would run the same checks, is a Delivery matter |

#### TD-040 — Hosting requirements and platform class

| Field | Detail |
| --- | --- |
| **Decision** | Host as one long-running Node application serving both the client files and the API on one site, on a managed platform. Record the requirements below. Defer the choice of vendor to the Delivery phase |
| **Context** | ADR-03 and ADR-12 require one origin. ADR-16 assumes one instance with in-memory state. `SCOPE.md` limits the budget. Pricing and free-tier terms change often, and could not be verified for this document |
| **Alternatives Considered** | A split deployment (static client hosting plus a separate API host). Serverless functions. Self-managed virtual machine |
| **Selected Option** | A managed platform that runs a long-lived Node process |
| **Reason for Selection** | It keeps one origin, one release unit, and one place to configure. It supports in-memory limits, a persistent database connection, and the page metadata role of the server |
| **Why Alternatives Were Rejected** | A split deployment breaks the same-site requirement and complicates cookies and page metadata. Serverless functions conflict with the persistent connection and in-memory limits, and make the page metadata role awkward. A self-managed machine adds security and patching work a solo developer should not take on |
| **Trade-offs** | A managed platform costs money, and free tiers may sleep when idle, which would slow the first request after a pause. That must be weighed against the budget |
| **Long-Term Impact** | The requirements below make any compliant platform acceptable, and keep migration between platforms feasible |
| **Amendment (M6.3)** | **Vendor chosen.** Render, in TD-050, with each requirement below checked against evidence in that entry and compared with Railway and Fly.io in Section 5.14. **Logs.** No evaluated vendor keeps standard output logs for 30 days at a price that fits the budget. Render keeps 7 days on a Hobby workspace and 14 on Professional, Railway keeps 7 days on Hobby and 30 on Pro, and Fly.io about 7. The requirement row stays as written, and TD-050 records the shortfall as a deviation for the owner to confirm. **Sleep.** The chosen instance type never sleeps, so the owner-acceptance clause is not used |

| Requirement | Why |
| --- | --- |
| Runs a long-lived Node process on the Active LTS line | TD-011 |
| Serves the client and API from one site | ADR-03, ADR-12 |
| Encrypted connections on a custom domain | TD-029 |
| Environment-supplied configuration and secrets | TD-046 |
| Builds native packages, or accepts the documented fallback | TD-026 |
| Collects standard output logs and keeps them at least 30 days | TD-028 |
| Reports crashes and restarts automatically | TD-042 |
| Allows restart on a signal with a graceful stop | TD-047 |
| Passes the client's address in a trusted forwarded header | TD-027 |
| Does not sleep on idle, or the owner accepts the delay | Reviewer experience |
| Cost fits the limited budget | `SCOPE.md` Section 8 |

#### TD-041 — Backup and data protection requirements

| Field | Detail |
| --- | --- |
| **Decision** | Require restorable backups of the database with at least 7 days of retention. Require a restore to be tested once before launch. Treat the choice of database tier as dependent on this requirement, with a scheduled export held outside the platform as the fallback. The procedure is Delivery work |
| **Context** | `DATABASE_DESIGN.md` S-10: the database holds the owner's only copy of the portfolio. Atlas features vary by tier, and could not be verified for this document |
| **Alternatives Considered** | No backups. Manual exports only. Relying on the vendor's durability alone |
| **Selected Option** | Managed backups if the tier provides them, otherwise scheduled exports stored elsewhere |
| **Reason for Selection** | Replication protects against hardware failure, not against deletion or error, and removal in this product is permanent (BR-004) |
| **Why Alternatives Were Rejected** | None leave a way back from an error |
| **Trade-offs** | May affect the cost of the database tier. Backups contain visitor messages, so they carry the same protection as the live data |
| **Long-Term Impact** | A tested restore also makes environment moves routine. Change history (`DATABASE_DESIGN.md` Section 12) is the longer-term answer to accidental deletion |
| **Amendment (M6.3)** | **Tier checked on 2026-12-13 against MongoDB's documentation.** An Atlas Free cluster has no backups unless an optional subscription is added (a private preview), and that keeps only the last four daily snapshots, below the 7 days required. A Flex cluster takes a daily snapshot automatically, cannot turn it off, and keeps the last eight, which meets the requirement. It has no point-in-time restore and no on-demand snapshot. A snapshot restores only to a whole Flex or M10 and larger cluster, so the restore test (M6.5) needs a temporary second cluster. Deleting a cluster deletes its snapshots. The tier chosen is Flex (TD-050). The fallback export is not needed, and stays the answer if the tier changes |
| **Amendment (M6.5 preparation)** | **Procedure written, not tested (2026-12-14).** The procedure and the empty test record are in `BACKUP_AND_RESTORE.md`. No restore has been run. MongoDB's own pages disagree on two points that this decision relies on. The backup overview says a Flex snapshot is kept up to eight days, while the restore page says a Flex cluster allows two snapshots. The backup overview and the restore API allow a Flex or an M10 and larger restore target, while the restore page lists a restriction on restoring to a Flex cluster. The retention of 7 days and the restore target are therefore unconfirmed until the cluster exists and the console is read. If the console shows less than 7 days of snapshots, the fallback export becomes required, not optional. Flex snapshots start 24 hours after the cluster is created, and a cluster-level restore deletes all data on its target, so the test target is always a separate cluster, never production. The database in use today is on Atlas Free, where the manual export is the only backup, and Flex remains the planned production target |

#### TD-042 — Monitoring and alerting

| Field | Detail |
| --- | --- |
| **Decision** | Use an external availability check on an existing public endpoint, the platform's crash and restart alerts, and the structured logs. Do not adopt a third-party error-tracking service in Version 1 |
| **Context** | `ARCHITECTURE_DESIGN.md` Section 19.1 and A-10: no health endpoint was added, because the API contract allows only endpoints that an approved requirement needs |
| **Alternatives Considered** | A dedicated health endpoint. A hosted error-tracking and performance service. No monitoring |
| **Selected Option** | The public site settings endpoint as the availability target, plus the platform's own alerts |
| **Reason for Selection** | Meets the need with no contract change and no new third party. An error-tracking service would receive error context that could include personal data, and is a new dependency outside `SCOPE.md` |
| **Why Alternatives Were Rejected** | A health endpoint needs an API change first (A-10). An error-tracking service adds cost and privacy questions. No monitoring would leave outages unnoticed |
| **Trade-offs** | The availability check also exercises the database, which is useful, but cannot distinguish causes. Less insight into client-side errors |
| **Long-Term Impact** | A dedicated health endpoint or an error-tracking service can be added through the normal change process (Section 9) |

#### TD-043 — Date and time conventions

| Field | Detail |
| --- | --- |
| **Decision** | Store and transmit all timestamps in UTC. Treat calendar dates as dates with no time zone. Treat a certification as expired from the day after its expiry date, judged in UTC. Format dates for display on the client with the browser's built-in internationalization support, with no date library |
| **Context** | `API_DESIGN.md` Section 3.2 sets the formats. The server derives `isExpired` (FR-CERT-003) |
| **Alternatives Considered** | A date library. Local time zones for derivations. Storing dates as timestamps |
| **Selected Option** | The conventions above |
| **Reason for Selection** | One reference removes time zone ambiguity. Built-in formatting covers the needs and avoids a dependency |
| **Why Alternatives Were Rejected** | A library adds weight for formatting only. Local time derivations would give different results by server location. Calendar dates stored as timestamps invite off-by-one-day errors |
| **Trade-offs** | A certification may show as valid or expired a few hours differently from the owner's local day. Accepted as immaterial |
| **Long-Term Impact** | Consistent behavior regardless of host location |

#### TD-044 — Fonts and static assets

| Field | Detail |
| --- | --- |
| **Decision** | Self-host fonts, using a small number of families and weights, and request nothing from third-party font services |
| **Context** | The strict content security policy (TD-029), performance, and visitor privacy |
| **Alternatives Considered** | A third-party font service. System fonts only |
| **Selected Option** | Self-hosted fonts, with system fallbacks |
| **Reason for Selection** | No third party learns of each visit. The policy stays strict. Fonts can be fingerprinted and cached like other files |
| **Why Alternatives Were Rejected** | A font service adds a third-party request on every first visit and relaxes the policy. System fonts alone limit the presentation |
| **Trade-offs** | Fonts count toward the bundle size and must be chosen with care. Licensing must permit self-hosting |
| **Long-Term Impact** | Fonts are part of the design tokens, so changing them is simple |

#### TD-045 — Browser support policy

| Field | Detail |
| --- | --- |
| **Decision** | Support the current and previous major versions of the main evergreen desktop and mobile browsers. Do not support legacy browsers |
| **Context** | `SCOPE.md` constrains support to current versions of modern browsers. Tailwind v4 and the cross-site checks (TD-030) both assume recent browsers |
| **Alternatives Considered** | Broader legacy support. Current version only |
| **Selected Option** | Current and previous major versions |
| **Reason for Selection** | Matches the scope, and the tools chosen. The audience (engineers and recruiters) uses current browsers |
| **Why Alternatives Were Rejected** | Legacy support would require different tools and extra code for almost no audience. Current-only would break users who have not yet updated |
| **Trade-offs** | A small share of old browsers will see a degraded or broken site |
| **Long-Term Impact** | The policy moves forward with browser releases. Changing it is a scope change |

#### TD-046 — Configuration management

| Field | Detail |
| --- | --- |
| **Decision** | Supply configuration through environment values. Use Node's built-in environment file support for development, and the hosting platform's settings for production. Validate all configuration at startup with Zod, and refuse to start on any problem. Generate each secret from a cryptographically secure source, with a separate value per purpose and per environment |
| **Context** | `ARCHITECTURE_DESIGN.md` Section 14 and ADR-23 |
| **Alternatives Considered** | A configuration library. A dotenv package. Configuration files in the repository. Defaults for secrets |
| **Selected Option** | The approach above, with no default for any secret |
| **Reason for Selection** | Built-in support removes a dependency. Validation turns a silent misconfiguration into an immediate failure. Separate secrets limit the effect of any single leak |
| **Why Alternatives Were Rejected** | Files in the repository leak secrets. Defaults for secrets are a vulnerability waiting for a missed override. A library duplicates Zod |
| **Trade-offs** | Startup fails on small mistakes. Changing a signing secret ends all sessions |
| **Long-Term Impact** | A new setting is added in one place and validated automatically |

#### TD-047 — Process lifecycle and graceful shutdown

| Field | Detail |
| --- | --- |
| **Decision** | When the platform asks the server to stop, it stops accepting new requests, completes those in progress within a short limit, closes the database connection, then exits. Process supervision is left to the platform |
| **Context** | The platform restarts the process on each release and on failure. An upload or a publish should not be cut in half |
| **Alternatives Considered** | A process manager inside the application. Abrupt exit |
| **Selected Option** | Graceful shutdown on signal, with platform supervision |
| **Reason for Selection** | Avoids half-finished operations during releases. Needs no extra tool |
| **Why Alternatives Were Rejected** | A process manager duplicates the platform. Abrupt exit risks the partial failures that Section 13 of the architecture is designed to avoid |
| **Trade-offs** | A stuck request delays shutdown up to the limit |
| **Long-Term Impact** | A prerequisite for running more than one instance |
| **Amendment (M4.1)** | The close of the database connection is bounded by the existing shutdown limit (`SHUTDOWN_TIMEOUT_SECONDS`). Past it, the connection is forced shut and the event `database_close_timeout` is logged, so a stuck close cannot keep the process alive. No new setting is added |

#### TD-048 — Testing tools

| Field | Detail |
| --- | --- |
| **Decision** | Use Vitest as the test runner in both areas. Use Testing Library with jest-dom and jest-axe for client components, including accessibility checks. Use Supertest for server HTTP tests and Playwright for end-to-end tests. Vitest, Testing Library, jest-dom, and jest-axe are installed now. Supertest and Playwright are installed by the milestone that first needs them |
| **Context** | `ARCHITECTURE_DESIGN.md` Section 23 left testing tools open, and Milestone 1.4 requires a runner before the first rule exists to test. The architecture's testability requirements stand: layers testable alone, external services behind gateways, and contract conformance checks at the API boundary. FR-A11Y applies to every component |
| **Alternatives Considered** | Jest and Mocha as runners. Cypress for end-to-end tests. Vitest browser mode. vitest-axe instead of jest-axe |
| **Selected Option** | Vitest 5 in both areas, with the jsdom environment on the client and the node environment on the server. Testing Library for React with jest-dom matchers. jest-axe with its published types, calling axe directly and asserting an empty violation list. Supertest for the server. Playwright for end-to-end work |
| **Reason for Selection** | Vitest shares Vite's configuration and transforms, so the client needs no second build setup, and it runs TypeScript and ES modules without extra configuration on the server. Testing Library tests behavior the way a visitor sees it. jest-axe wraps the axe engine and is maintained. Supertest tests the HTTP layer without opening a port. Playwright covers the full path through a real browser. Maintenance was checked on 2026-10-26 from the npm registry: Vitest 5.0.5 (published 2026-10-19), Testing Library React 16.3.3 (2026-08-27), jest-dom 7.0.1 (2026-08-09), jest-axe 11.0.0 (2026-07-26), Supertest 7.3.1 (2026-10-02), Playwright 1.64.1 (2026-10-25) |
| **Why Alternatives Were Rejected** | Jest needs extra transform setup for a Vite and ES module project. Mocha needs separate assertion and mocking libraries. Cypress overlaps Playwright. vitest-axe has not been published since 2025-01 and is at version 0.1 |
| **Trade-offs** | Vitest globals are enabled on the client because Testing Library's automatic cleanup needs them, and disabled on the server, where tests import what they use. Coverage uses the V8 provider, which is fast but less precise on branches than instrumentation. jsdom does not compute layout, so contrast and layout checks need Playwright |
| **Long-Term Impact** | Tests sit beside the code they test (TD-049). Each area has one smoke test that proves the runner works, to be removed when real tests exist. Continuous integration, which would run the same commands, is Milestone 6.1. Test strategy and coverage targets belong to the Delivery phase |

#### TD-049 — Project layout, module template, aliases, and boundary rules

| Field | Detail |
| --- | --- |
| **Decision** | Fix the concrete layout of both areas as below, enforce the dependency rules of `ARCHITECTURE_DESIGN.md` Sections 6.1 and 7.4 with lint, and name files in kebab-case. Folders are created only when they have content. The layout changes only by updating this entry and the lint rules together |
| **Context** | The architecture defines layers and rules but not folders (Sections 6.2 and 23, document update G-D1). TD-020 requires feature slices that mirror the server's modules. TD-039 requires the layer rules to be enforced |
| **Alternatives Considered** | Server folders by layer (all controllers together). Client folders by technical type. A lint-free convention enforced by review. Server path aliases through a compile-time rewriting tool |
| **Selected Option** | **Client** (`client/src`): `app/` (application shell), `routing/`, `layouts/`, `features/<public or admin>/<feature>/`, `shared-ui/`, `data-access/`, `state/`, `utils/`, `config/`, and `test/` (test setup and helpers only). `main.tsx` is the entry file. **Server** (`server/src`): `modules/<module>/`, `middleware/`, `gateways/` (the media gateway is `gateways/media/`), `lifecycle/`, `database/`, `utils/`, and `config/`, with `index.ts` as the entry file. **Module template, server**: each entity module `<name>` holds `<name>.routes.ts`, `<name>.controller.ts`, `<name>.service.ts`, `<name>.repository.ts`, `<name>.model.ts`, `<name>.mappers.ts` (public and admin response mappers, where both exist), and `<name>.schema.ts` (request validation). **Module template, client**: each feature holds `pages/`, `components/`, `forms/` (form definitions and input rules), `api/` (its data-access definitions), `types.ts`, and an `index.ts` that exports what routing needs. A feature adds only the parts it has. **Tests** sit beside the code as `<file>.test.ts` or `<file>.test.tsx`. **Aliases**: the client uses `@/` for `client/src/`, for example `@/shared-ui/button`. The server uses Node subpath imports, for example `#utils/greet` and `#modules/projects/projects.service`. **Boundary rules**: the client rules are the dependency table in Section 6.1, with each layer allowed only what the table lists, and a feature allowed to import only its own folder. The server rules are Section 7.4: routes reach controllers only, controllers reach services only, services reach their own module's repository and other modules' services, only repositories reach models, repositories reach only their own module's model, and only `gateways/media` may import the media SDK. **Environment templates**: `client/.env.example` and `server/.env.example`, names only |
| **Reason for Selection** | Feature and module folders keep everything for one area together and give the same names on both sides (TD-020). A suffix on each server file shows its layer in any file list and lets lint classify it. A kebab-case name avoids case-only differences between operating systems with case-insensitive files and the case-sensitive servers they deploy to, and satisfies TD Section 6, which asks for one file naming style. Aliases make the layer visible in every import and remove long relative paths. Node subpath imports are resolved by Node itself, by the compiler, by the development runner, and by Vitest, so compiled output needs no rewriting step and no extra package. Lint rules turn the written dependency rules into automatic checks, and each rule was proven by a deliberate violation that failed lint |
| **Why Alternatives Were Rejected** | Layer folders split one entity across many places and break the module template. Type-based client folders were rejected in TD-020. Review alone depends on memory. A rewriting tool adds a dependency and a build step for a problem Node already solves |
| **Trade-offs** | The suffix convention must be followed for lint to classify a file, and an unclassified file is not checked. The server alias map needs the `source` condition in the compiler, the development runner, and the test runner. Lint enforces boundaries between files and layers, not their contents. The boundary plugin is a young major version, so its configuration is pinned and re-verified when it is upgraded |
| **Long-Term Impact** | New features and modules follow the templates without new decisions. The client's `@/` alias and the server's `#` imports are the only alias forms. If a shared area between client and server is ever needed, this entry and ADR-21 change together |
| **Amendment (M4.1)** | The server layout also has `lifecycle/` (startup and shutdown hooks, present since Milestone 2.1) and `database/` (the data library: connection, conventions, error translation, plain records). `database/` may import itself and `utils/`. Repositories may import `database/` and `utils/`, models may import `database/` and `utils/`, and `lifecycle/` may import `database/`, `utils/`, and itself. Services, controllers, routes, and middleware may not import it. Lint carries the same change |

#### TD-050 — Production hosting, domain, database, media account, secrets, and cost

| Field | Detail |
| --- | --- |
| **Decision** | Host the application on Render as one web service on the Starter instance type, in a Hobby workspace. Keep the data on MongoDB Atlas on the Flex tier, and the images on a Cloudinary Free account that only production uses. Serve the site on one custom domain over encrypted connections. Hold every production secret only in the hosting platform's settings. The plans, the environment checklist, and the cost record follow this table. This entry plans and records. It does not buy, create, or provision anything |
| **Context** | Milestone 6.3, with gates G-O11 and G-O13. TD-040 left the vendor open because prices and free-tier terms could not be verified. They were checked on 2026-12-13 against the vendors' own documentation and pricing pages, listed in the last row. `SCOPE.md` limits the budget and gives no figure. The code already fixes what the host must do: one long-lived process (TD-040), a number of trusted proxy steps (`TRUST_PROXY_HOPS`, TD-027), Node 24 (`.nvmrc` and `engines`), the native `argon2` package (TD-026), in-memory limits that assume one instance (ADR-16), and a graceful stop on `SIGTERM` or `SIGINT` (TD-047) |
| **Requirements** | The eleven rows of the TD-040 table, each checked in the evidence table below. From earlier decisions: database backups kept at least 7 days (TD-041), an application database user with the least privilege and restricted network access (SA-3), production secrets that differ from development and exist only in the platform (TD-046, SA-12), no email service (A-15, G-O11), and a cost the owner accepts (`SCOPE.md` Section 8) |
| **Alternatives Considered** | Hosting: Render, Railway, and Fly.io, compared in Section 5.14. Screened out without a full comparison: Vercel and Netlify (functions, not a long-lived process), Heroku (its low-cost plan sleeps on idle, according to third-party sources not checked with the vendor), and a self-managed machine (rejected in TD-040). Database: Atlas Free, Atlas Flex, and dedicated clusters (M10 and above). Media: one Cloudinary account for both environments, or one account for each |
| **Selected Option** | **Hosting:** one Render web service, Starter instance (0.5 CPU, 512 MB, always on), one instance, in the region closest to the database. **Database:** one Atlas Flex cluster on MongoDB 8.0 or later, one database `portfolio_production`, one application user with `readWrite` on that database only, and an IP access list holding only Render's outbound ranges for the service's region. **Media:** a Cloudinary Free account used by production only, with one named production API key. **Domain:** one domain, its root address as the canonical host and as `SITE_URL`, with `www` redirecting to it. **Secrets:** one per purpose, generated for production, set only in the service's environment settings. **Email:** none |
| **Reason for Selection** | Render has a fixed price of $7 a month, never sleeps on a paid instance, reads the repository's `.nvmrc` (Node 24 is its default for new services), builds Node projects without a container file, sends `SIGTERM` with a configurable wait (30 seconds by default, longer than `SHUTDOWN_TIMEOUT_SECONDS`), issues and renews certificates on custom domains, and publishes the outbound address ranges that the database access list needs. Railway's Hobby plan has no static outbound addresses, so Atlas would have to accept every address. Railway also sends `SIGKILL` at once unless a setting is added, and does not promise a fixed number of proxy steps, which is what `TRUST_PROXY_HOPS` assumes. Its Pro plan fixes the first two and gives 30 days of logs, but costs $20 a month against $7. Fly.io costs about the same with a dedicated egress address, but needs a container file and its own command-line tool, and its Free plan terms are three weeks old (2026-11-23). Atlas Flex is the cheapest tier whose backups meet TD-041, because the Free tier keeps four snapshots. Cloudinary Free covers the expected volume |
| **Why Alternatives Were Rejected** | **Render Free:** sleeps after 15 minutes without traffic and takes about a minute to wake, and may be restarted at any time. **Render Professional:** 14 days of logs still miss the requirement, and dedicated outbound addresses on it cost $100 a month per set. **Railway Hobby:** no restricted database access, immediate `SIGKILL` by default, 7 days of logs. **Railway Pro:** $20 a month minimum for a gap that one accepted deviation closes. **Fly.io:** held as the first alternative if Render fails in M6.4 or its price changes. **Vercel and Netlify:** functions do not fit the persistent connection and in-memory limits (TD-040). **Atlas Free:** backups of four days at most, and Atlas pauses Free clusters that are inactive for 30 days. **Atlas M10 and above:** from $60 a month, for point-in-time restore and on-demand snapshots that Version 1 does not need. **One Cloudinary account for both environments:** the account has one environment, so they would share a cloud name and could reach each other's images |
| **Trade-offs** | **Logs.** Render keeps 7 days on a Hobby workspace, and TD-040 asks for 30. No evaluated option meets 30 days within budget. The deviation is accepted for launch, pending the owner's confirmation. Logs hold no personal data (TD-028). The options to close it later are a log stream to a syslog provider, which Render allows on every plan and which needs no code change but adds a third party that TD-028 chose to avoid, or a move to Railway Pro at $20 a month. **Overlap on deploy.** Render starts the new instance, moves traffic, and stops the old one after 60 seconds, so two instances exist for about a minute. Rate-limit counters are per instance and are already reset by every restart (TD-027), and the sign-in block is stored in the database. ADR-16 is unchanged in steady state. **Shared outbound ranges.** The access list narrows Atlas to Render's region, not to this service. The credentials remain the main control. Dedicated addresses are not bought. Flex clusters support no private endpoints and no network peering. **Backups.** No point-in-time restore, so a restore can lose up to a day of changes. **Memory.** 512 MB holds the server, and each sign-in hash uses 64 MiB (TD-026) at no more than 10 sign-ins per 15 minutes per client. This is checked in M6.4 with the timing check. **Media keys.** Granular key permissions are documented as a paid-plan feature, so the Free plan may force a broader key than SA-3 wants (see the media plan) |
| **Risks** | **Prices or terms change** (all vendors, and Fly.io's Free plan is new): re-check each price on the day of purchase, and keep the migration path of TD-040. **Payment:** every paid service needs a card the vendor accepts for the owner's billing country, so confirm this before creating accounts. **Flex usage:** above 100 operations per second the monthly price rises in steps to $30. Set the Opcounter alert. **Hop count wrong (R-23):** proven in M6.4. **Native build fails:** the TD-026 fallback. **DNS or certificate delay:** start the domain early. **Shared ranges change:** Render lists the ranges per service, so re-copy them when the database check in M6.4 runs and at each review |
| **Long-Term Impact** | The application has no vendor-specific code, and all configuration is environment values (TD-046). Moving to Railway or Fly.io changes hosting settings and the access list, not the application. The database and media accounts are independent of the host |
| **Amendment (M6.4, preparation)** | **Written before any deployment; no check has run on the host.** `render.yaml` sets the build and start commands, `autoDeployTrigger: checksPass`, and the 10 values the checklist sets by hand (8 as `sync: false`). **Build finding:** production mode skips devDependencies during the build, so the commands use `npm ci --include=dev`; verified in a clean copy, where the build fails without it. **Indexing:** public pages had no `noindex`, so every shell answer now carries `X-Robots-Tag: noindex` until the switch of M13.1 (N-11). **Open:** no health endpoint (port check only), the operations tool needs a terminal on the host, and the region must match Atlas. The results of the host checks are recorded in `DEPLOYMENT_RUNBOOK.md` Section 1 and change this entry only if they change a decision |
| **Assumptions** | A1: Render's Hobby-workspace log retention of 7 days applies to this service. A2: a `.com` renewal costs $10 to $12 a year. A3: Railway's monthly cost is an estimate from its published rates. A4: one proxy step on Render, until M6.4 proves it. A5: Cloudinary allows a second Free account. A6: the Atlas access list applies to Flex clusters. A7: the Atlas region and the Render region can be matched. Each is marked where it is used, and A2 to A7 require verification before purchase or provisioning |
| **Deferred** | Domain purchase, account creation, database provisioning, media account, secret generation, deployment configuration, and every check that needs a running deployment (M6.4). Backup restore test (M6.5). Availability check vendor (M14.3) |
| **Sources (checked 2026-12-13)** | Render: `render.com/docs/free`, `/pricing`, `/docs/logging`, `/docs/node-version`, `/docs/custom-domains`, `/docs/outbound-ip-addresses`, `/docs/dedicated-ips`, `/docs/notifications`, and the articles on zero-downtime deploys and on DDoS and client addresses. Railway: `docs.railway.com` pricing plans, deployment teardown, static outbound IPs, `railway.com/pricing`, and staff replies on `station.railway.com` about forwarded headers. Fly.io: `fly.io/pricing`, the changelog entry of 2026-11-23, `docs.fly.io` egress IPs and request headers. Atlas: Flex costs, Flex limitations, Flex and Free cluster backups. Cloudinary: billing and plans, pricing, product environment settings. **Third party, to re-check at purchase:** Fly.io log retention (modelence.com comparison), the Fly.io egress address price and registrar prices (quotaguard.com and hostinger.com comparisons), Heroku sleeping (dev.to), and Railway memory cost, which is an estimate from the published rates |

**Status markers used in this entry.** ✓ Verified: checked on 2026-12-13 against the vendor's own page, or against the repository. △ Planned: a plan the owner carries out, and nothing exists yet. ⚠ Deferred: belongs to a later milestone, or requires verification before purchase.

**TD-050 evidence against the TD-040 requirements.** Results: ✓ Met (from the vendor's documentation), ⚠ Deferred to M6.4 (only a real deployment proves it), ✓⚠ Deviation (verified shortfall, owner to confirm).

| TD-040 requirement | Evidence for Render, Starter instance | Result |
| --- | --- | --- |
| Long-lived Node process on the Active LTS line | Paid instances run continuously. Node version comes from `NODE_VERSION`, then `.node-version`, then `.nvmrc`, then `engines`. The repository's `.nvmrc` holds `24`, and the platform default for services created from 2026-10-21 is 24.22.1 | ✓ Met. ⚠ Confirm the version in the build log (M6.4) |
| One site for client and API | One Express process serves both (M6.2), behind one web service address | ✓ Met |
| Encrypted connections on a custom domain | Certificates for custom domains are issued and renewed by the platform, and http is redirected to https. The server also refuses plain http in production and sends strict transport for a year | ✓ Met. ⚠ Check in a real browser (M6.4) |
| Environment-supplied configuration and secrets | Per-service environment variables and secrets are set in the dashboard. Nothing is read from a file in production | ✓ Met |
| Builds native packages, or accepts the fallback | Native Node runtime with a build command on Debian. `argon2` 0.45.2 ships a prebuilt Linux binary and also compiled from source in M4.3 | ⚠ Deferred to M6.4 (TD-026) |
| Standard output logs kept at least 30 days | 7 days on Hobby, 14 on Professional, 30 on Scale and Enterprise. Log streams to a syslog provider on every plan. HTTP request logs from Professional | ✓⚠ Deviation: 7 days, owner to confirm |
| Reports crashes and restarts automatically | Email and Slack notifications and webhooks exist for events such as a failed deploy. Which events exist on a Hobby workspace is not stated in the pages checked. TD-042 adds an external availability check | ⚠ Deferred to M6.4 |
| Restart on a signal with a graceful stop | `SIGTERM` after traffic moves, then `SIGKILL` after the wait: 30 seconds by default, 1 to 300 configurable. The server stops on `SIGTERM` and `SIGINT` within `SHUTDOWN_TIMEOUT_SECONDS` (10 by default) | ✓ Met. ⚠ Observe a deploy (M6.4) |
| Client address in a trusted forwarded header | `X-Forwarded-For` gets the proxy address appended, and a client-supplied value is not cleared, so only entries counted from the right are trusted. Render's own article uses one step. A community report found the visitor one place further left, which would mean two | ⚠ Deferred to M6.4. △ Start at 1 (A4) |
| Does not sleep on idle | Paid compute plans never spin down. Only Free web services do | ✓ Met |
| Cost fits the limited budget | $7 a month, flat. Total in the cost record | ✓ Met, △ owner to confirm the total |

**Production environment checklist.** The source of truth is `server/src/config/environment-schema.ts`. `server/.env.example` lists the same 37 names, and this checklist changes with them (TD-046). ✓ The names, the secret or non-secret split, and the defaults were verified against the schema by a script on 2026-12-13. △ The production values are planned, and none is set yet. Every value is set in the Render service's environment settings, and no value is in the repository. Production sets 10 values by hand: the 9 with no default and `TRUST_PROXY_HOPS`. `PORT` comes from the platform. The other 26 keep their defaults.

Runtime:

| Variable | Purpose | Secret or non-secret | Where configured |
| --- | --- | --- | --- |
| `NODE_ENV` | Selects the environment. `production` turns on the https redirect and the client build check | Non-secret | Platform settings, set to `production` |
| `PORT` | Port the server listens on | Non-secret | Supplied by the platform, not set by hand. The server default is 5000. Confirm in M6.4 that the server binds the port it is given |
| `SHUTDOWN_TIMEOUT_SECONDS` | How long in-flight requests may finish during shutdown (TD-047). Default 10 | Non-secret | Not set. The default is below the platform's 30-second wait |
| `TRUST_PROXY_HOPS` | Proxy steps whose forwarded address is trusted (TD-027). Default 0 | Non-secret | Platform settings, set. Start at 1 and prove it in M6.4. The default is wrong in production |
| `LOG_LEVEL` | Least severe level logged (TD-028). Default `info` | Non-secret | Not set |

Database:

| Variable | Purpose | Secret or non-secret | Where configured |
| --- | --- | --- | --- |
| `DATABASE_URL` | `mongodb+srv://` connection string of the application user | Secret | Platform settings only |

Media service:

| Variable | Purpose | Secret or non-secret | Where configured |
| --- | --- | --- | --- |
| `CLOUDINARY_CLOUD_NAME` | Names the media account. It is part of every image address and decides which images the content security policy allows (TD-029) | Non-secret | Platform settings, set |
| `CLOUDINARY_API_KEY` | Identifies the server to the media service | Secret | Platform settings only |
| `CLOUDINARY_API_SECRET` | Signs uploads and authorizes deletes | Secret | Platform settings only |
| `CLOUDINARY_FOLDER` | Root destination of production images (TD-032) | Non-secret | Platform settings, set to a production-only name |

Session:

| Variable | Purpose | Secret or non-secret | Where configured |
| --- | --- | --- | --- |
| `ACCESS_TOKEN_SECRET` | Signs access credentials | Secret | Platform settings only |
| `REFRESH_TOKEN_SECRET` | Signs renewal credentials. Must differ from the access secret | Secret | Platform settings only |
| `ACCESS_TOKEN_TTL_SECONDS` | Access lifetime. Default 900 (TD-016) | Non-secret | Not set |
| `SESSION_INACTIVITY_LIMIT_SECONDS` | Inactivity limit. Default 7200 | Non-secret | Not set |
| `SESSION_MAX_LIFETIME_SECONDS` | Maximum session life. Default 86400 | Non-secret | Not set |

Limits:

| Variable | Purpose | Secret or non-secret | Where configured |
| --- | --- | --- | --- |
| `PAGE_SIZE_PROJECTS_DEFAULT` | Default page size of projects. Default 12 | Non-secret | Not set |
| `PAGE_SIZE_ARTICLES_DEFAULT` | Default page size of articles. Default 10 | Non-secret | Not set |
| `PAGE_SIZE_ADMIN_DEFAULT` | Default page size of admin lists. Default 20 | Non-secret | Not set |
| `PAGE_SIZE_PUBLIC_MAX` | Largest public page size. Default 50 | Non-secret | Not set |
| `PAGE_SIZE_ADMIN_MAX` | Largest admin page size. Default 100 | Non-secret | Not set |
| `UPLOAD_MAX_BYTES` | Largest image upload. Default 5242880 | Non-secret | Not set |
| `DUPLICATE_MESSAGE_WINDOW_SECONDS` | Window for duplicate contact messages. Default 60 | Non-secret | Not set |

Rate limits (TD-027, values as approved in G-O5):

| Variable | Purpose | Secret or non-secret | Where configured |
| --- | --- | --- | --- |
| `RATE_LIMIT_PUBLIC_READ_MAX` | Public reads per window. Default 120 | Non-secret | Not set |
| `RATE_LIMIT_PUBLIC_READ_WINDOW_SECONDS` | Public read window. Default 60 | Non-secret | Not set |
| `RATE_LIMIT_CONTACT_MAX` | Contact submissions per window. Default 5 | Non-secret | Not set |
| `RATE_LIMIT_CONTACT_WINDOW_SECONDS` | Contact window. Default 3600 | Non-secret | Not set |
| `RATE_LIMIT_SIGN_IN_MAX` | Sign-in attempts per window. Default 10 | Non-secret | Not set |
| `RATE_LIMIT_SIGN_IN_WINDOW_SECONDS` | Sign-in window. Default 900 | Non-secret | Not set |
| `RATE_LIMIT_RENEWAL_MAX` | Session renewals per window. Default 20 | Non-secret | Not set |
| `RATE_LIMIT_RENEWAL_WINDOW_SECONDS` | Renewal window. Default 900 | Non-secret | Not set |
| `RATE_LIMIT_PASSWORD_MAX` | Password changes per window. Default 5 | Non-secret | Not set |
| `RATE_LIMIT_PASSWORD_WINDOW_SECONDS` | Password change window. Default 900 | Non-secret | Not set |
| `RATE_LIMIT_ADMIN_MAX` | Admin requests per window. Default 120 | Non-secret | Not set |
| `RATE_LIMIT_ADMIN_WINDOW_SECONDS` | Admin window. Default 60 | Non-secret | Not set |
| `RATE_LIMIT_UPLOAD_MAX` | Image uploads per window. Default 20 | Non-secret | Not set |
| `RATE_LIMIT_UPLOAD_WINDOW_SECONDS` | Upload window. Default 600 | Non-secret | Not set |

Site:

| Variable | Purpose | Secret or non-secret | Where configured |
| --- | --- | --- | --- |
| `SITE_URL` | Public address. Page metadata base, the only origin the cross-site check accepts, and the host of the https redirect (TD-029, TD-030) | Non-secret | Platform settings, set to `https://` and the canonical host |

**Production secrets strategy.** △ Planned: no secret exists yet. ✓ Verified in the code: the startup checks and the log redaction named below. Secrets exist only in the platform's settings. Nothing is kept in the repository, in `.env.example` (names only), in documents, in chat, or in logs (the logger removes every value of `secretValuesOf`, including the credentials inside the connection string). Each one is generated for production and shared with no other environment. Where a value cannot be shown again by its provider, no other copy is kept, and a lost value is replaced, not recovered.

| Secret | Purpose | Category | Where stored | Development and production separation |
| --- | --- | --- | --- | --- |
| `DATABASE_URL` | Gives the server its database access | Database | Platform settings only. The Atlas user's password cannot be shown again, so a lost one is reset in Atlas and the setting updated | A separate cluster, database, and user. Development uses its own local database (README) |
| `CLOUDINARY_API_KEY` | Identifies the server to the media service | Media | Platform settings only | A separate account and key. Development keys never reach production |
| `CLOUDINARY_API_SECRET` | Signs uploads and authorizes deletes | Media | Platform settings only. It can be shown again in the media console, which needs a verified login | As above |
| `ACCESS_TOKEN_SECRET` | Signs access credentials | Session | Platform settings only. No other copy | Generated for production with `openssl rand -hex 32` |
| `REFRESH_TOKEN_SECRET` | Signs renewal credentials | Session | Platform settings only. No other copy | Generated separately with the same command. The server refuses to start if the two are equal, shorter than 32 characters, or made of fewer than 8 distinct characters |

Rotating either session secret ends every session (TD-016). Rotating a database or media secret means creating the new value at the provider, setting it, redeploying, and then removing the old one. Two things are secret but are not configuration: the Admin password, typed at the prompt of the operations tool when the owner account is created (M6.4) and stored only as an Argon2id hash, and the owner's logins to Render, Atlas, Cloudinary, the registrar, and GitHub, which belong in a password manager with a second factor.

**Domain plan.** △ Planned. ✓ The Render behavior named below (certificates, `www` redirect, IPv6) was verified on 2026-12-13, and the server behavior was verified in the code. ⚠ The name, registrar, price, and expiry date are deferred to purchase, and the price requires verification before purchase (A2). Nothing is bought here. The name is the owner's choice, and the record below is filled in at purchase.

| Item | Plan |
| --- | --- |
| Requirement | One domain serves the whole site, client and API (ADR-03). Its address is `SITE_URL`, the only origin the cross-site check accepts |
| Registrar | Chosen at purchase. Look for a renewal price equal to the first-year price or at cost, free privacy for the contact details, a second factor on login, a domain lock, automatic renewal, and DNS records that can be edited freely. Third-party comparisons list `.com` renewals of $9.98 to $11.08 at Cloudflare Registrar, Spaceship, and Porkbun. Re-check the price on the day. The contact email must be one the owner controls and that is not on the new domain |
| Canonical host | The root address (`https://<domain>`). When the root is added, Render also adds `www` and redirects it to the root. Because the origin check accepts only `SITE_URL`, the other host must always redirect and never serve the site |
| DNS | Root: the address record that Render shows when the domain is added. `www`: a name alias to the service's `onrender.com` address. Remove any IPv6 (`AAAA`) records, which Render does not support. Records are DNS-only, with no extra proxy or CDN in front, because another proxy changes the number of steps that `TRUST_PROXY_HOPS` counts (R-23). Use a 1-minute TTL while verifying and raise it afterwards. No mail records (A-15) |
| HTTPS | Render issues and renews the certificate and redirects http to https. The server also redirects or refuses plain http in production and sends strict transport security for one year including subdomains, so every subdomain of the site's host must serve https as well. No plain-http subdomain is ever created under it |
| Setup order | Buy the domain. Add it in the service's Custom Domains settings. Create the DNS records. Select Verify and wait for the certificate. Set `SITE_URL` to the https address and redeploy. In a real browser, check that https loads, http and `www` redirect, the cookies are `Secure`, and there are no content policy violations (M6.4). Disable the `onrender.com` address only after that check |
| Renewal tracking | Record at purchase: registrar, domain, registered on, expires on, automatic renewal on or off, renewal price, and the payment method. Set reminders 60 and 14 days before the expiry date. A lapsed domain stops the site and the sign-in. **Status: pending purchase. Registrar, domain, and expiry date are not yet recorded** |

**Production database plan.** △ Planned, nothing provisioned. ✓ The Flex prices, limits, and backup behavior were verified on 2026-12-13. ⚠ Requires verification before purchase: that the access list applies to Flex (A6) and that the regions match (A7).

| Item | Plan |
| --- | --- |
| Provider and tier | MongoDB Atlas, Flex tier. MongoDB 8.0 or later, which matches the major version of the test engine (README). $8 a month for up to 100 operations a second, in steps to $30 at 500. Limits that matter: 5 GB of data and indexes, 500 connections (the pool is 10), 100 databases |
| Region | One of the regions Flex supports, closest to the Render service. Chosen at provisioning and recorded in the M6.4 findings |
| Backups and restore | A daily snapshot, automatic and not removable, with the last eight kept, which meets the 7 days of TD-041. No point-in-time restore and no on-demand snapshot. A restore goes to a whole Flex or M10 and larger cluster, so the test and the written procedure (M6.5) use a temporary second cluster that is deleted afterwards. Deleting a cluster deletes its snapshots, so export first. Backups hold visitor messages, so the Atlas account has a second factor and one owner |
| Least privilege user | One application user with the built-in `readWrite` role on `portfolio_production` only, as in the README for development. It also serves the operations tool. No Atlas administrator credential is ever given to the application |
| Network | The access list holds only Render's outbound ranges for the service's region, copied from the service's Outbound tab (M6.4). Never `0.0.0.0/0`. The owner's own address is added only for a task that needs it, with an expiry, and removed afterwards. Whether Flex honors the access list is not stated among its listed limits, so confirm when the cluster is created. Flex has no private endpoints and no peering, and connections use TLS |
| Connection string | The `mongodb+srv://` string from Atlas for the application user, set as `DATABASE_URL` in the platform and nowhere else. Make the password with `openssl rand -hex 24`, which needs no percent-encoding. The server redacts it from logs and refuses to start when it cannot connect |
| Alerts | Flex supports alerts for connections, size, network, and operations a second. Set size near 5 GB and operations above 100 a second, which is where the price rises |

**Media account plan.** △ Planned, nothing created. ✓ The Free plan allowance, the single environment, and the key and role behavior were verified on 2026-12-13. ⚠ Requires verification before purchase: that a second Free account is allowed (A5) and which roles the Free plan offers.

| Item | Plan |
| --- | --- |
| Provider and plan | Cloudinary (TD-017), Free plan: 25 credits a month, counted over a rolling 30 days and shared by storage, bandwidth, and transformations, with a 10 MB image limit (the application limit is 5 MB). Limits are soft |
| Production account | A Free account has one product environment. Production therefore gets its own Cloudinary account, with its own cloud name, and development keeps its own. Check Cloudinary's terms for a second free account first. If it is not allowed, the fallback is one account with a production-only folder and two named keys, which is weaker because each environment can reach the other's images |
| Destination | `CLOUDINARY_FOLDER` is a production-only root, with per-record destinations below it (TD-032). The name is chosen at provisioning |
| Credentials | A named API key for production only, not the root key. A new key has no permissions until a role is assigned, so assign the smallest role that allows upload, delete, delete by destination, and listing (TD-032). Granular per-method permissions are documented as a paid feature, so on Free the smallest working system role is used. If only a full-access role works, record it as the one SA-3 exception and treat `CLOUDINARY_API_SECRET` as the highest-impact secret. The secret never reaches a browser |
| Separation | Different cloud name, key, secret, and folder from development. The content security policy follows `CLOUDINARY_CLOUD_NAME` automatically (TD-029), so check for violations in M6.4 |
| Rotation | Create a second key, set it, redeploy, then disable and delete the old one |

**Cost record.** ✓ Hosting, database, and media prices were verified on 2026-12-13, in US dollars before tax. △ The domain figure is an assumption (A2). ⚠ Re-check every figure on the day of purchase.

| Item | Provider and plan | Monthly | Yearly | Basis and assumptions |
| --- | --- | --- | --- | --- |
| Hosting | Render Starter, Hobby workspace | $7.00 | $84.00 | Workspace $0 plus compute, billed per second |
| Database | Atlas Flex | $8.00 expected, $30.00 ceiling | $96.00 | Under 100 operations a second. Steps: $15, $21, $26, $30 at 200, 300, 400, 500 |
| Media | Cloudinary Free | $0.00 | $0.00 | 25 credits a month. A paid plan starts at $89 a month billed yearly, and is not planned |
| Domain | One `.com` at a flat-renewal registrar (assumed) | about $0.90 | about $11 renewal | Assumption from third-party comparisons, $10 to $12. Not bought. The real price and the renewal date are recorded at purchase |
| Email | None (A-15) | $0.00 | $0.00 | No provider, no mail records |
| Dedicated outbound addresses | Not bought | $0.00 | $0.00 | $100 a month per set on a Professional workspace, rejected |
| Availability check | Chosen in M14.3 (TD-042) | $0.00 assumed | $0.00 | A free tier is assumed |
| **Expected total** | | **about $16 a month** ($15.00 billed monthly plus the domain) | **about $191** | Ceiling about $38 a month if the database reaches 500 operations a second |

`SCOPE.md` gives no budget figure, so the owner confirms that about $16 a month, and a ceiling of about $38, fits.

**Open items before M6.4.** ⚠ Deferred. None is done by this entry.

| Item | Owner action |
| --- | --- |
| Confirm vendors, the 7-day log deviation, the removal of the email service, and the cost | Confirm G-O11 and G-O13 |
| Billing | Confirm that each vendor accepts the owner's card and billing country, before creating accounts |
| Domain | Choose the name and registrar, buy the domain, and record the renewal date |
| Database | Create the Flex cluster, the application user, and the access list. Set `DATABASE_URL` in the platform |
| Media | Check the second-account terms, create the production account and key, and set the four Cloudinary values |
| Secrets | Generate the two session secrets with `openssl rand -hex 32` and set them in the platform |

---

## 5. Technology Comparison Tables

Each comparison judges the options for **this project**: one owner, a modest audience, a fixed contract, a limited budget, and a need to show professional practice. A tool that is better in general can still be wrong here.

### 5.1 React vs Next.js

| Criterion | React single-page application (chosen) | Next.js |
| --- | --- | --- |
| Fit with the approved stack | Exact | Replaces or overlaps the Express API and routing |
| Search visibility | Metadata supplied by the server. Content client-rendered | Server rendering built in |
| Architecture impact | None (ADR-03, ADR-14) | Alters the one-server, one-API design |
| Operational complexity | One Node server | Framework runtime, or two servers |
| Learning and complexity | Smaller surface | Large surface (rendering modes, caching, conventions) |
| Cost of reversal | Low | Higher once adopted |
| **Verdict for this project** | **Chosen.** Requirements are met without changing the approved architecture | Revisit only if indexing proves inadequate (Section 9) |

### 5.2 MongoDB vs PostgreSQL

| Criterion | MongoDB (chosen) | PostgreSQL |
| --- | --- | --- |
| Fit with the data design | Records are self-contained, with embedded lists | Would split lists into tables and join them |
| Relationships | None needed in Version 1 | Excellent when relationships exist |
| Integrity guarantees | Rules enforced in the model layer and indexes | Strong, built in |
| Content shape change | Easy | Needs migrations |
| Managed hosting for a small project | Mature, with a small tier | Mature, with several options |
| Approved stack | Yes | No |
| **Verdict for this project** | **Chosen.** Fits the design with no critical reason to change | A sound alternative if relationships grow |

### 5.3 REST vs GraphQL

| Criterion | REST (chosen) | GraphQL |
| --- | --- | --- |
| Query flexibility | Fixed shapes | Client-defined |
| Needed here | Fixed screens, fixed shapes | Not needed |
| Server complexity | Low | Higher (schema, resolvers, query cost control) |
| HTTP caching and status codes | Native | Reduced |
| Contract readability | Endpoint tables | Schema |
| Approved design | `API_DESIGN.md` | Not designed |
| **Verdict for this project** | **Chosen** | Reconsider if clients need many varied views |

### 5.4 Redux Toolkit vs Context API vs Zustand

| Criterion | Redux Toolkit (chosen) | Context API | Zustand |
| --- | --- | --- | --- |
| Already required by the stack | Yes (RTK Query) | No | No |
| Extra dependency | None | None | One |
| Re-render control | Selectors | Weak | Selectors |
| Developer tooling | Strong | Limited | Good |
| Ceremony for small state | Higher | Low | Low |
| **Verdict for this project** | **Chosen.** The store exists anyway | Causes broad re-renders as state grows | Adds a second state system beside the store |

### 5.5 RTK Query vs TanStack Query

| Criterion | RTK Query (chosen) | TanStack Query |
| --- | --- | --- |
| Integration with the store | Built in | Separate |
| Invalidation model | Tags | Query keys |
| Extra dependency | None beyond Redux Toolkit | One |
| Ecosystem and documentation | Good | Larger |
| Approved stack | Yes | No |
| **Verdict for this project** | **Chosen.** One library for state and data | A fine library, but a duplicate here |

### 5.6 Tailwind CSS vs Bootstrap

| Criterion | Tailwind v4 (chosen) | Bootstrap |
| --- | --- | --- |
| Distinctive look | Full control through tokens | Recognizable default look |
| Token system | Built in | Limited |
| Styling runtime | None | None |
| Prebuilt components | None. Built in-house | Many |
| Output size | Small, only what is used | Larger unless trimmed |
| Learning curve | Utility vocabulary | Familiar to many |
| **Verdict for this project** | **Chosen.** Distinct presentation and consistent tokens | Faster start, but a generic result |

### 5.7 Vite vs Create React App

| Criterion | Vite (chosen) | Create React App |
| --- | --- | --- |
| Maintenance | Active | Not maintained |
| Development speed | Fast | Slow |
| Production output | Fingerprinted, split | Fingerprinted, split |
| Configuration | Simple, extensible | Hidden, hard to extend |
| **Verdict for this project** | **Chosen** | Rejected as unmaintained |

### 5.8 Zod vs Yup

| Criterion | Zod (chosen) | Yup |
| --- | --- | --- |
| TypeScript inference | Strong | Weaker |
| Works on server and client | Yes | Yes |
| Rejecting unknown fields | Native strict mode | Possible but less direct |
| Form library support | Yes | Yes |
| Approved stack | Yes | No |
| **Verdict for this project** | **Chosen.** One library on both sides | Adequate, but weaker types |

### 5.9 Express vs Fastify

| Criterion | Express 5 (chosen) | Fastify |
| --- | --- | --- |
| Approved stack | Yes | No |
| Raw speed | Adequate | Higher |
| Built-in schema validation | No (Zod used) | Yes (its own system) |
| Middleware ecosystem | Largest | Large, plugin-based |
| Async error handling | Native in version 5 | Native |
| Familiarity | Highest | Lower |
| **Verdict for this project** | **Chosen.** Performance is not the constraint | A good choice for high-throughput services |

### 5.10 Session approach: signed credentials in cookies vs server-side sessions

| Criterion | Signed credentials in cookies (chosen) | Server-side sessions |
| --- | --- | --- |
| Approved stack | Yes | No |
| Needs a session store or entity | No | Yes (a data-model change) |
| Per-session revocation | No (all-or-nothing) | Yes |
| Per-request cost | One small lookup | One session lookup |
| Complexity | Moderate (two credentials, renewal) | Lower |
| **Verdict for this project** | **Chosen.** Approved, and the all-or-nothing limit is acceptable for one Admin | Preferable if multiple devices need independent sign-out |

### 5.11 Article format: Markdown vs sanitized HTML vs structured editor model

| Criterion | Restricted Markdown (chosen) | Sanitized HTML | Structured editor model |
| --- | --- | --- | --- |
| Safe by construction | Yes, no raw markup | No, depends on sanitizer | Depends on renderer |
| Image text alternatives | Native | Attribute | Field |
| Listing images for cleanup | Parse the text | Parse the markup | Walk the model |
| Editor weight | Light | Heavy | Heavy |
| Portability | High | Medium | Low (editor-specific) |
| Author experience | Syntax with a toolbar | Visual | Visual |
| **Verdict for this project** | **Chosen** | Sanitization errors would be security flaws | Heavy for the content in scope |

### 5.12 Password hashing

| Criterion | Argon2id (chosen) | bcrypt | scrypt |
| --- | --- | --- | --- |
| Current recommendation | Preferred | Acceptable | Acceptable |
| Memory-hard | Yes | No | Yes |
| Input length limit | None practical | Yes | None practical |
| Dependency | Native library | Native or pure library | Built into Node |
| **Verdict for this project** | **Chosen**, with scrypt as fallback | Older | Valid fallback |

### 5.13 Hosting classes

| Criterion | Managed long-running Node (chosen) | Split static plus API | Serverless functions | Self-managed machine |
| --- | --- | --- | --- | --- |
| One origin | Yes | No | Possible, with effort | Yes |
| Same-site cookies (ADR-12) | Yes | Needs extra setup | Possible | Yes |
| Page metadata role (ADR-14) | Natural | Awkward | Awkward | Natural |
| In-memory limits and persistent connection | Yes | n/a | No | Yes |
| Operational work | Low | Low to moderate | Low | High |
| **Verdict for this project** | **Chosen** | Conflicts with ADR-03 and ADR-12 | Conflicts with ADR-16 | Too much work for one person |

### 5.14 Hosting vendors

Checked on 2026-12-13 for an always-on 0.5 GB web service. A cell without a marker is ✓ verified from the vendor's own page on 2026-12-13. A figure marked third party comes from another source. ⚠ marks what was not verified and requires verification before purchase. Section 5.13 chose the class, and TD-050 chooses the vendor.

| Criterion | Render, Starter (chosen) | Railway, Hobby | Fly.io |
| --- | --- | --- | --- |
| Plan checked | Hobby workspace ($0 plus compute), Starter instance, 0.5 CPU, 512 MB | Hobby plan, $5 a month minimum with $5 of usage included | Free plan ($5 of usage a month, card required), shared-cpu-1x Machine with 512 MB |
| Cost for this workload | $7.00 a month, flat | About $5 to $6, △ estimated (A3) from the published rates ($10 per GB of memory a month, $20 per vCPU a month) and not measured | About $3.69, inside the $5 allowance. A static egress address adds about $3.60 (third party) |
| Free plan behavior | Free web services sleep after 15 minutes without traffic and take about a minute to wake. Not used | A Free plan exists for services that sleep. Not used | The Free plan does not sleep a Machine that runs all month |
| Idle sleeping | None on paid instances | Sleeping is a separate option and stays off | Stopping on idle is an app setting and stays off |
| Build and runtime | Native Node runtime. Reads `.nvmrc`. Node 24 is the default for new services | Builds without a container file. ⚠ Node 24 and the `argon2` build were not verified | Builds a container image, normally from a Dockerfile. The repository has none, so M6.4 would add Docker |
| Log retention | 7 days (Hobby), 14 (Professional), 30 (Scale, Enterprise). Syslog log streams on every plan | 7 days (Hobby), 30 days (Pro, $20 a month minimum) | About 7 days in the hosted log search, in beta (third party). More needs a log shipper app that you run |
| Trusted proxy | `X-Forwarded-For` has the proxy address appended and client values are kept. Trust counted from the right. One step in Render's article, two in a community report | The edge replaces client values, but Railway does not promise one entry or a fixed number of steps, and advises keying on `X-Real-IP`, which this server does not read | Sets `Fly-Client-IP` and `X-Forwarded-For`. ⚠ The number of steps is not stated |
| Restart and shutdown | `SIGTERM` after traffic moves, `SIGKILL` after 30 seconds by default (1 to 300). Email and Slack notifications. ⚠ Which events a Hobby workspace gets is not stated | `SIGTERM`, then `SIGKILL` after the draining time, which is 0 seconds unless `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` is set | ⚠ Not verified: signal and wait are set per app |
| Environment variables | Per service in the dashboard | Service variables. ⚠ Not verified in detail | Secrets and settings through its command-line tool. ⚠ Not verified in detail |
| Restricted database access | Published outbound ranges per region, shared by other customers. Dedicated addresses need Professional and $100 a month per set | No static outbound addresses on Hobby. Pro has three, possibly shared. Otherwise Atlas must accept every address | Static egress addresses per app and region, about $3.60 each (third party) |
| **Verdict for this project** | **Chosen** | Rejected: open database access, immediate kill by default, no fixed proxy steps | First alternative. Dedicated egress address, but needs Docker, and its Free plan is new |

---

## 6. Engineering Standards

High-level standards. They say what must be true, not how to write it.

| Standard | Statement |
| --- | --- |
| **Type safety** | Strict type checking on both sides. No untyped escape hatches without a written reason. External input is typed only after validation, since types do not exist at runtime |
| **Consistent naming** | Fields match `DATABASE_DESIGN.md` and `API_DESIGN.md` exactly. Types and components use capitalized names. Functions and variables use lower camel case. Files use one naming style throughout. The same concept has the same name on client and server |
| **Modular design** | One module per entity on the server, one feature per area on the client. Modules do not reach into each other's internals |
| **Separation of concerns** | Rules live in services. HTTP knowledge stays in controllers. Queries stay in repositories. Presentation stays in the client. The server decides, the client displays |
| **Reusable components** | A pattern used in a second place moves to shared UI. Features do not copy shared behavior |
| **API consistency** | Every endpoint follows the contract's shapes, status codes, error codes, and naming. A change to behavior changes the contract first |
| **Error handling philosophy** | Expected failures are typed, named, and reported with a plain-language message and a stable code. Unexpected failures are logged in detail and shown generically. Nothing fails silently, and nothing is reported as success unless it happened |
| **Validation philosophy** | Distrust all input. Check shape at the edge, rules in services, and constraints in the data layer. Reject, do not repair. The client's checks are for convenience, and the server's are for safety |
| **Security** | Safe by default: protected admin routes, allow-listed outputs, no secrets in code, minimal personal data, no sensitive data in logs |
| **Accessibility** | Built into shared components. Every feature is checked against keyboard use, focus, labels, contrast, and reduced motion before it is complete |
| **Documentation** | Code explains how. Documents explain why and what. A change to a documented contract updates the document in the same change |
| **Dependencies** | Each new dependency is justified, noted in this document, and reviewed against DP-10 |
| **Source control** | Work in small, focused changes on short-lived branches, merged to a protected main branch. Commit messages state what and why in a consistent form |
| **Self-review** | Without a second reviewer, every change is reviewed against a written checklist: contract match, layer rules, validation, error handling, accessibility, and documentation |
| **Definition of done** | A feature is done when it meets its requirement's acceptance criteria, passes the quality checks, honors the standards above, and its documents are current |

---

## 7. Coding Philosophy

| Principle | Meaning in Practice |
| --- | --- |
| **Readability over cleverness** | Code is written to be read by the owner in a year. A clear, longer solution beats a compact, obscure one |
| **Consistency over personal preference** | One way to do each common thing. A pattern is changed everywhere or not at all |
| **Explicit over implicit** | Behavior is visible in the code. Avoid hidden defaults, hooks that change data silently, and surprising side effects |
| **Simplicity over premature optimization** | Build the simple version first. Optimize only when a measured problem exists. The expected load does not call for it |
| **Make illegal states hard** | Types, fixed value sets, and constraints make invalid data difficult to express |
| **Fail loudly and early** | Configuration errors stop startup. Invalid input is rejected at the edge. Problems appear where they occur |
| **Small units, single purpose** | Functions and modules do one thing, named for what they do |
| **Rules in one place** | A business rule has one home. A duplicated rule is a defect waiting |
| **Comments explain why** | The code says what. A comment says why, or records a trade-off |
| **Delete what is not needed** | Unused code, options, and dependencies are removed |
| **Contract first** | The contract is changed before the code that depends on it |
| **Respect the boundaries** | The layer and feature rules are followed even when a shortcut is faster |

---

## 8. Risks and Trade-offs

| Decision | Risk | Mitigation |
| --- | --- | --- |
| **Single repository (TD-001)** | Areas blur together without enforced boundaries. Unrelated history mixes | Import restrictions (TD-039). Commits scoped to one area where possible. Revisit if the areas drift |
| **React single-page application (TD-002, TD-036)** | Client-rendered content is indexed less well than server-rendered content | Server-supplied metadata and correct statuses. Monitor search indexing after launch. Server rendering is the documented next step (Section 9) |
| **Redux Toolkit (TD-006)** | Used as a data cache or for every small state | The rule that server data never enters it. Review any new slice |
| **RTK Query (TD-007)** | Stale public data breaks BR-006. Incorrect invalidation hides changes | Revalidate public reads on page entry. Each write declares what it makes stale. Check during acceptance |
| **MongoDB (TD-013)** | Weaker integrity guarantees than a relational database. Case-insensitive uniqueness depends on a specific index setting | No cross-record references by design. Unique indexes enforced in the data layer. Check the setting at launch |
| **Mongoose (TD-014)** | Hidden behavior from hooks and defaults. Data model drift between schema and design | Business rules kept out of hooks. Schemas reviewed against `DATABASE_DESIGN.md` |
| **JWT in cookies (TD-015, TD-016)** | Secret leak lets someone act as the Admin. No per-session revocation | Secrets only in configuration, distinct per purpose. Short access life. Sign-out and password change end sessions. Rotating a secret ends all sessions |
| **Cross-site protection without tokens (TD-030)** | Relies on browser behavior and a same-site deployment | Three independent layers. Supported browsers only. Replace with a token scheme if the client is ever hosted separately |
| **REST (TD-018)** | Many endpoints, with some over-fetching | Summary shapes and the aggregated Dashboard call. Additive evolution |
| **No shared code (ADR-21, TD-009)** | Types and rules drift between client and server | The contract is the single source and is changed first. Contract conformance checks (Delivery). Shared area if drift is seen |
| **Restricted Markdown (TD-023)** | Authors find syntax less convenient. A parser flaw lets unsafe content through. A forgotten text alternative cannot be told from a decorative image | Toolbar and preview. A safe renderer that never inserts raw markup, plus a strict content policy. Upload endpoint requires a choice. Editor prompts at insertion |
| **Single server instance and in-memory limits (ADR-16, TD-027)** | Limits reset on restart. Not valid with several instances | Values are generous for real use. A shared store is required before scaling out |
| **No server-side cache (ADR-15, TD-037)** | More database reads | Volume is small. Revalidation avoids resending data. A CDN or cache can be added with the freshness rule in mind |
| **Cloudinary (TD-017, TD-031)** | Quota or terms change. Public images reachable by address. A vendor outage blocks uploads | Gateway isolation. Limit on image size and dimensions. Uploads fail cleanly. The site continues to read existing images if uploads fail |
| **Image cleanup (TD-032)** | Deleted images remain reachable until cleanup | Bounded retries and logging. Owner-run cleanup. Scheduled cleanup is a future option |
| **Express 5 (TD-012)** | Middleware that has not been updated for the new major version | Check each middleware at selection. Fall back to the previous major if a critical one is incompatible |
| **Tailwind v4 (TD-005)** | Newer tool, ecosystem changing. Requires recent browsers | Use the documented defaults. Browser policy (TD-045) matches |
| **Native password hashing (TD-026)** | Native build failure on the host | Documented fallback to the standard library method |
| **Library maintenance (all)** | A library becomes unmaintained | Prefer widely used libraries. Isolate behind boundaries. Review dependencies regularly (TD-038) |
| **Supply chain (all)** | A compromised dependency | Few dependencies. Lockfile installs only. Advisory checks when updating |
| **Hosting (TD-040)** | Chosen platform sleeps, costs more, or lacks a requirement | Requirements table. Vendor selected against it in Delivery |
| **Backups (TD-041)** | Tier lacks backups, or restore is never tested | Fallback export. Restore test before launch |
| **Documentation approach (TD-022)** | Documents go stale and lose credibility | Update documents in the same change as code. Version and status in each header |
| **Custom CMS (TD-021)** | Scope grows into a general product | Scope Change Policy. Vision boundaries |
| **Solo developer (all)** | No second reviewer. Single point of failure | Written self-review checklist. Documentation. Automated checks. Operations tool and tested backups for recovery |

---

## 9. Future Re-evaluation

The following decisions may be revisited. Each has an explicit trigger so that a change is made for evidence and not preference. Any change that adds functionality goes through the Scope Change Policy (`SCOPE.md` Section 14) and updates the earlier documents first.

| Decision or Possibility | Revisit When | Likely Direction |
| --- | --- | --- |
| **Server rendering of page content** (TD-002, TD-036) | Search results show that client-rendered content is poorly or slowly indexed | Add rendering at the Web Delivery boundary, or adopt a rendering framework if the architecture is reopened |
| **Search engine or search service** | Content volume makes browsing difficult, and search is added to scope | A new capability, starting with a database text index. A separate service only if that is insufficient |
| **GraphQL** (TD-018) | Clients need many varied views of the same data that fixed shapes serve poorly | Add beside REST for the affected views, not as a replacement |
| **Microservices** | A part of the system needs independent scaling or ownership. Not expected for a single-owner portfolio | Extract that part only. No change to the rest |
| **Event-driven processing and background jobs** | Notifications, newsletters, scheduled cleanup, or analytics are approved | Add a job mechanism. Scheduled media cleanup would be the first use (TD-032) |
| **Shared package for types and rules** (ADR-21, TD-009) | A contract mismatch reaches users, or drift is found more than once | Add a third repository area for shared definitions |
| **Shared store for limits and sessions** (TD-027) | More than one server instance is needed | Add a shared store, behind the same middleware |
| **Per-session records** (TD-015) | Per-device sign-out is wanted, or more than one administrator exists | Add a session entity and update the data design |
| **Server-side cache or CDN** (TD-037) | Traffic grows to where reads are costly | Add a CDN with the same revalidation rules |
| **PostgreSQL** (TD-013) | Relationships between records, reporting, or multiple authors become central | Migrate through the repository layer, with a planned data migration |
| **Markdown subset** (TD-023) | Authors need tables, code highlighting, or other elements | Extend the subset by decision. Consider a structured model only if Markdown becomes limiting |
| **Third-party error tracking** (TD-042) | Client-side errors cannot be diagnosed from logs | Adopt one with data-minimizing settings, and update the dependency list |
| **Dedicated health endpoint** (TD-042) | Monitoring needs more than availability | Add through an API change |
| **Session lifetimes** (TD-016) | Real use shows too many sign-ins or too long an exposure | Adjust configuration |
| **Hosting platform** (TD-040) | Cost, reliability, or a requirement is not met | Migrate, since the requirements keep platforms interchangeable |
| **Animation library** (TD-010) | Bundle weight or use does not justify it | Replace with CSS transitions |
| **Accessible primitives library** (TD-025) | Maintenance concerns | Switch to the listed substitute inside shared UI |
| **Package manager** (TD-038) | Workspaces or shared packages are introduced | Move to a workspace-capable setup |
| **Testing tools** (TD-048) | A chosen tool is no longer maintained, or the Delivery phase sets a test strategy | Re-verify maintenance and record the change here |

---

## 10. Architecture Alignment

### 10.1 How decisions realize architecture decisions

| Architecture Decision | Realized By |
| --- | --- |
| ADR-01 Single repository | TD-001, TD-038 |
| ADR-02 One client, admin loaded on demand | TD-002, TD-004, TD-024 |
| ADR-03 One server and one origin | TD-040, TD-029, TD-044 |
| ADR-04, ADR-05 Layered backend and thin repositories | TD-019, TD-014, TD-039 |
| ADR-06 REST | TD-018, TD-012 |
| ADR-07 MongoDB, embedded structures | TD-013, TD-014, TD-033 |
| ADR-08 TypeScript | TD-003, TD-039 |
| ADR-09 RTK Query, Redux for client state only | TD-006, TD-007 |
| ADR-10 Client input rules, server authoritative | TD-008, TD-009 |
| ADR-11 Cookie session and `sessionsValidFrom` | TD-015, TD-016, TD-026 |
| ADR-12 Cross-site protection | TD-016, TD-030, TD-029 |
| ADR-13 Upload through the API | TD-017, TD-031, TD-032 |
| ADR-14 Web Delivery metadata | TD-036, TD-037 |
| ADR-15 No server cache | TD-037 |
| ADR-16 Single instance, in-memory limits | TD-027, TD-040 |
| ADR-17 Logs as audit trail | TD-028 |
| ADR-18, ADR-19 Mappers and typed errors | TD-012, TD-009 |
| ADR-20 Gateways | TD-017, TD-031 |
| ADR-21 No shared code | TD-001, TD-009, TD-038 |
| ADR-22 In-memory edit snapshot | TD-006, TD-024 |
| ADR-23 Fail-fast configuration | TD-046, TD-009 |
| ADR-24 Best-effort change tracking | TD-013 (no transactions) |

### 10.2 How decisions fill items the architecture left open

| Open Item | Settled By |
| --- | --- |
| Credential lifetimes | TD-016 |
| Article content format (`API_DESIGN.md` OI-1) | TD-023 |
| Exact limit values (`API_DESIGN.md` OI-4) | TD-027 |
| Index definitions | TD-033 |
| Password hashing method | TD-026 |
| Logging tool and retention | TD-028 |
| Server-side validation approach (A-18) | TD-009 |
| Setup procedure (A-12) | TD-034 |
| Hosting requirements | TD-040 |
| Sitemap (A-3) | TD-036, pending the owner |

### 10.3 The "critical reason" test for changing the approved stack

The brief allows changing the stack only for a critical architectural reason. None of the following was found to be critical:

- **Search visibility of a client-rendered application.** Met by server-supplied metadata and correct statuses (TD-036).
- **Relational integrity.** The design has no cross-record references (TD-013).
- **Revocation of individual sessions.** All-or-nothing revocation is adequate for one Admin (TD-015).
- **Server-side validation tooling.** Zod is added to the server, but nothing is replaced (TD-009).

The stack is therefore unchanged. Supplementary libraries beyond the listed context (a router, accessible primitives, a Markdown pipeline, logging, security headers, upload parsing, rate limiting, password hashing, and token handling) fill gaps and replace nothing. Section 14, C-14 records this.

### 10.4 Technology placement

```mermaid
flowchart TB
    subgraph Client["Client application"]
        UI["React, Tailwind v4, Radix primitives, Framer Motion"]
        RT["React Router"]
        FM["React Hook Form with Zod"]
        ST["Redux Toolkit: client state"]
        DA["RTK Query: data access"]
        MD["Markdown renderer and editor"]
    end

    subgraph Server["Server application: Node.js LTS, Express 5"]
        MW["Middleware: Helmet headers, rate limiting, origin checks, Pino logs"]
        RTE["Routes and controllers, Zod request validation"]
        SV["Services"]
        RP["Repositories with Mongoose"]
        GW["Media gateway with the Cloudinary SDK"]
        AU["Authentication: JWT library, Argon2id"]
        WD["Web Delivery: page metadata"]
    end

    DB[("MongoDB Atlas")]
    CL[("Cloudinary")]

    UI --> RT --> FM --> DA
    ST --- DA
    MD --- UI
    DA --> MW --> RTE --> SV --> RP --> DB
    SV --> GW --> CL
    SV --> AU
    WD --> SV
```

---

## 11. Constraints

| Constraint | Source | Decisions It Influenced |
| --- | --- | --- |
| **Solo developer** | `SCOPE.md` Section 8 | Few dependencies (TD-038). Automated checks (TD-039). Managed services (TD-013, TD-017, TD-040). Written self-review (Section 6) |
| **Limited time** | `SCOPE.md` Section 8 | Simple structure (ADR-02, ADR-03). No shared package (TD-001). Markdown, not an editor framework (TD-023) |
| **Portfolio project** | `SCOPE.md` Section 8 | Custom CMS (TD-021). Documentation approach (TD-022). Recognizable, mainstream tools |
| **Educational objective** | `SCOPE.md` Section 8 | Approved stack kept. Learning value as a tie-breaker (DP-7) |
| **MERN stack with TypeScript** | `SCOPE.md` Section 8 | TD-002 to TD-014 |
| **Limited hosting budget** | `SCOPE.md` Section 8 | One server and one origin (TD-040). No error-tracking service (TD-042). No shared store or cache (TD-027, TD-037) |
| **Current versions of modern browsers** | `SCOPE.md` Section 8 | Tailwind v4 (TD-005). Browser policy (TD-045). Origin checks (TD-030) |
| **Phases in order** | `SCOPE.md` Section 8 | Contract-first (TD-022). No change to earlier documents without updating them (DP-12) |
| **No notifications, no email** | `SCOPE.md` Section 5, D-1 | No email service. No background jobs (TD-032, TD-042) |
| **Privacy of visitor messages** | `DATABASE_DESIGN.md` P-7 | No personal data in logs (TD-028). No third-party error tracking (TD-042). Backups protected (TD-041) |
| **Accessibility baseline** | `FUNCTIONAL_REQUIREMENTS.md` Section 9 | Accessible primitives (TD-025). Lint rules (TD-039). Motion handling (TD-010) |
| **Facts that could not be verified** | This document | Library versions and maintenance status, hosting and database tier terms. They are verification steps at the start of implementation (Section 2.4) |

---

## 12. Out of Scope

This document does not define:

| Excluded | Belongs To |
| --- | --- |
| Source code | Implementation |
| Concrete folder and file layout | Implementation planning |
| Database schema definitions | `DATABASE_DESIGN.md` and implementation |
| API implementation | Implementation, per `API_DESIGN.md` |
| Configuration files | Implementation |
| Container, deployment, and hosting setup, and the choice of hosting vendor | Delivery phase |
| CI/CD | Delivery phase |
| Test strategy and coverage targets (tools are chosen in TD-048) | Delivery phase |
| Visual design, wireframes, and the choice of fonts and colors | Design work |
| New features | Not permitted. Handled through the Scope Change Policy |

---

## 13. Conclusion

These decisions remove the remaining open questions that would otherwise have to be answered during coding. The approved stack is confirmed for this project, with each tool's reasons and costs recorded. The items earlier documents left for this phase now have answers: how long sessions last, what article bodies are made of, how limits are set, which indexes exist, how the first account is created, how passwords are protected, what is logged, and what the hosting platform must provide. Where a decision still needs the owner, or a vendor, or a later phase, it is marked.

The decision log also makes the project's reasoning reviewable. A reader can see why Next.js was not used, why Markdown was chosen over a visual editor, why the session design needs no new entity, and what each choice gives up. When circumstances change, Section 9 says what evidence should reopen a decision, so changes follow evidence.

With this document, **Stage 2 — Design** is complete: the data, the contract, the structure, and the tools are all defined. Implementation planning can begin from this point. It must follow the layer and feature rules, build to the contract, and record every new decision here with the next identifier. Section 14 lists the small updates to earlier documents that should be made before implementation relies on them.

---

## 14. Alignment with Previous Phases and Open Decisions

No earlier decision was changed, and no feature was added or removed. The items below record how conflicts between documents were handled, which earlier documents need small updates, and what needs the owner's confirmation.

### 14.1 Inconsistencies in earlier documents and how they were handled

| # | Matter | Handling |
| --- | --- | --- |
| C-1 | **Hosting platform.** `ARCHITECTURE_DESIGN.md` Section 23 assigns "hosting platform choice" to the Delivery phase, while Sections 4.4 and 24 assign it to Technical Decisions. The brief for this document excludes deployment | This document records the requirements and the platform class (TD-040), and leaves the vendor and scripts to Delivery. `ARCHITECTURE_DESIGN.md` Sections 4.4 and 24 now say vendor choice is a Delivery matter (applied in Milestone 1.5, document update G-D1) |
| C-2 | **Folder layout.** `ARCHITECTURE_DESIGN.md` Section 23 assigns it to Technical Decisions, while the brief for this document excludes folder implementation | Principles only here (TD-020, Section 6). The concrete layout is implementation planning, recorded as TD-049. `ARCHITECTURE_DESIGN.md` Section 23 now says so (applied in Milestone 1.5, document update G-D1) |
| C-3 | **Testing tools.** `ARCHITECTURE_DESIGN.md` Section 23 assigned them to Delivery | Chosen earlier, in Milestone 1.4 (TD-048), because the roadmap needs a runner before the first rule exists to test. Test strategy and coverage targets stay with Delivery |

### 14.2 Items needing updates to earlier documents

| # | Matter | Treatment | Update to Earlier Document |
| --- | --- | --- | --- |
| C-4 | **Article format (OI-1).** Resolved as restricted Markdown (TD-023). Images in an article are found by parsing the body and by the per-record media destination (TD-032) | Closes the open item. ADM-ART-11 and ADM-ART-12 can leave provisional status | `API_DESIGN.md` Sections 6.7, 7.7, and 22 (OI-1): state that `body` is restricted Markdown, and describe how images are referenced. `DATABASE_DESIGN.md` 6.7 and C-13: record the format |
| C-5 | **Text alternatives for images in the body.** The server cannot tell a forgotten text alternative from a deliberate empty one | Enforced at upload (one is required unless the image is declared decorative) and in the editor's insert step | Note the limit in `API_DESIGN.md` Section 7.10 |
| C-6 | **Fixed identifiers for single-record entities (TD-034).** `DATABASE_DESIGN.md` Section 6.0 says an identifier is "generated when the record is created" | Treated as consistent, because a fixed identifier is still assigned by the system once. It enforces DV-010 and DV-011 without an extra field | Clarify `DATABASE_DESIGN.md` Section 6.0 to allow system-assigned fixed identifiers for User and Setting |
| C-9 | **Closure of K-10 and session behavior.** Details in TD-016 and TD-030 | No contract change | `API_DESIGN.md` Sections 8.8 and 16 (K-10), 5.5, and `DATABASE_DESIGN.md` 6.1 (C-9), as already proposed in `ARCHITECTURE_DESIGN.md` A-2 and A-4 |
| C-11 | **Rate limit values (OI-4).** Set in TD-027 | `API_DESIGN.md` Section 15 stays indicative | Optionally record the values in `API_DESIGN.md` Section 15 |

### 14.3 Needing the owner's confirmation

| # | Matter | Default Applied |
| --- | --- | --- |
| C-7 | **Session lifetimes.** 15 minutes, 2 hours of inactivity, 24 hours maximum (TD-016) | As stated. Adjustable by configuration |
| C-8 | **Password reset by the owner through the operations tool.** Makes the "recovery handled outside the product" assumption (D-5) concrete (TD-034) | Provided. It is not a product feature and exposes no new interface |
| C-10 | **Sitemap.** Proposed in `ARCHITECTURE_DESIGN.md` A-3 | Included by default (TD-036). Removing it affects nothing else |
| C-12 | **Rate limit values** (TD-027) | As stated. Adjustable |
| C-13 | **Image cleanup gap** (TD-032, `ARCHITECTURE_DESIGN.md` A-16). A failed deletion can leave an image reachable by direct address until the owner runs the cleanup action | Accepted for Version 1 |

### 14.4 Matters of awareness

| # | Matter | Note |
| --- | --- | --- |
| C-14 | **Libraries beyond the technology context.** React Router, accessible primitives, a Markdown pipeline, Pino, a security header library, an upload parser, a rate limiter, an Argon2id library, a JWT library, a content-type detection library, and the Cloudinary SDK | None replaces a listed technology. They fill gaps the listed technologies leave. Names and maintenance status are verified at implementation start (Section 2.4) |
| C-15 | **Zod on the server.** The technology context lists Zod for the client | Used on the server too (TD-009). ADR-21 still holds: no shared code, so schemas are written on each side |
| C-16 | **Duplicate list of public routes.** The client router and Web Delivery both know the public page patterns (TD-036) | A drift risk. Both follow the contract and the route table, and a conformance check is a Delivery task |
| C-17 | **Facts not verified.** Current library versions, library maintenance status, hosting and database tier terms | Verified at the start of implementation. No decision depends on a specific price or version |
| C-18 | **Express 5 compatibility.** Newer major version | Each middleware is checked at selection. Fallback to the previous major version is documented (Section 8) |
| C-19 | **Skill uniqueness by index rule.** `DATABASE_DESIGN.md` DV-008 requires case- and space-insensitive uniqueness | Implemented as a unique index with a case-insensitive comparison rule (TD-033). Whitespace trimming is done before storage (DV-019) |
| C-20 | **No new endpoints.** The operations tool and the availability check add no API endpoints | Confirmed |

### 14.5 Pending decisions from `FUNCTIONAL_REQUIREMENTS.md`

| Decision | Effect on Technical Decisions |
| --- | --- |
| **D-3** Project publishing state | None on tool choices. If rejected, only the publish operation and index on status for projects change |
| **D-4** Featured projects | None on tool choices. The index in TD-033 simplifies |
| **D-5** Password recovery | If added as a product feature, it needs an email service, a new dependency, and changes to TD-034 |
| **D-6** Downloadable résumé | The upload policy (TD-031) and media organization (TD-032) would extend to a document type, and Web Delivery or the API would serve it |

### 14.6 Consistency confirmed

- No approved technology was replaced. No decision contradicts an architecture decision (ADR-01 to ADR-24).
- No decision adds a feature or an API endpoint. The operations tool is outside the product.
- Every item that earlier documents deferred to this phase is either decided or marked as deferred with a reason.
- No source code, configuration files, folder layouts, or deployment scripts appear in this document.