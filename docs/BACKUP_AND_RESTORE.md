# Backup and Restore

How the project's database is backed up, how a backup is restored into a separate place, and how a restore is proven (M6.5, TD-041, TD-050). Today the database in use is on MongoDB Atlas Free (development), and production on Atlas Flex is a plan. The database holds the owner's only copy of the portfolio, and removal is permanent in Version 1. A backup that has never been restored is an assumption, not a protection.

**Rules for every step.** No secret goes into the repository, this document, a command line, a screenshot, a log, or the record in section 12. Database passwords are typed only at a hidden prompt. Replace every `<placeholder>` with the real value at the time, and never write the real value back into this file.

## 1. Status

**Prepared, not verified.** This document is the procedure and the empty test record. No backup was configured, no restore was run, and nothing below was observed on a real cluster. A result is written into section 12 only after somebody observed it. `Not run` means nobody has run it, and it is not a pass.

| M6.5 task (roadmap)                                         | State                                                                                                                                                               |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Enable backups with at least 7 days of retention, or export | Current (Atlas Free): manual export strategy written (section 2.3). No export was run or scheduled. Future (Flex): snapshot strategy written, retention **Not run** |
| Restore the latest backup into a separate database          | Procedures written (sections 5 and 6). **Not run**                                                                                                                  |
| Verify that the User and the Setting exist and are intact   | Checklist written (section 7). **Not run**                                                                                                                          |
| Verify that the application runs against the restored copy  | Steps written (section 8). **Not run**                                                                                                                              |
| Write the procedure, with exact steps and the time it took  | Steps written. Time **Not run** (the record has the fields, section 12)                                                                                             |
| Confirm that backups carry the same access protection       | Rules written (section 9). Each rule **Not verified** on the real account                                                                                           |
| Schedule a restore test for each release point              | Schedule written (section 11). The tests themselves are in the future                                                                                               |
| Restored copy deleted after the test                        | Cleanup steps written (section 10). **Not run**                                                                                                                     |

The Definition of Done of M6.5 is **not met**, and no roadmap box is ticked. Section 13 lists what stays open and why.

## 2. Backup strategy

### 2.0 Current state and future target

|                 | Current                                                                      | Future production target                                                                    |
| --------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Environment     | MongoDB Atlas **Free** (development)                                         | MongoDB Atlas **Flex** (planned, TD-041 and TD-050). Nothing is provisioned or deployed yet |
| Backup strategy | Manual `mongodump` export held outside the platform (procedure B, section 6) | Managed daily snapshot (procedure A, section 5), with procedure B kept as the fallback      |
| Restore test    | Procedure B                                                                  | Procedure A, and procedure B                                                                |
| Status          | **Not run**                                                                  | **Not run**, and cannot start until the Flex cluster exists                                 |

**Decision of record (TD-041, amended in M6.3, TD-050).** Production is planned to run on Atlas **Flex** and to rely on its managed daily snapshot. That is a plan. No production deployment exists (M6.4 is preparation only) and no Flex cluster has been provisioned. Until it exists, the database in use is on Atlas Free, which has no managed backup, so the manual export of procedure B is the only backup strategy that exists today. Everything below about snapshots describes the future Flex target.

The Atlas **Free** tier is not suitable for production. It has no managed backups unless an optional preview subscription is added, and that keeps only four daily snapshots, below the 7 days required. That is why the export is the current strategy, and why Free would not carry the production data.

### 2.1 What MongoDB's documentation says, and what must be confirmed

These statements come from MongoDB's published documentation, read on 2026-12-14. They are not observations of this project's cluster, and they describe the future Flex target, except the command line tools row, which also applies to Free. Each one marked **Confirm** is checked in the console when the cluster exists, and the result goes into the record.

| Topic                    | Documentation says                                                                                                                                                                                                           | Confirm in the console                                                     |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Schedule                 | One snapshot a day, automatic, cannot be disabled, no custom policy. Snapshots start 24 hours after the cluster is created                                                                                                   | The first snapshot appears no earlier than that. **Confirm**               |
| Retention                | The backup overview says each snapshot is kept up to eight days (TD-041 uses this). The restore page says a Flex cluster allows only two snapshots. **The two pages disagree**                                               | Count the snapshots listed after 7 days and record the count. **Confirm**  |
| Restore target           | The backup overview and the restore API say a Flex snapshot restores to another Flex cluster or to M10 and larger. The restore page lists a restriction about restoring to Flex                                              | Which target clusters the restore dialog offers. **Confirm**               |
| Scope                    | Flex and Free snapshots restore as a whole cluster only. Database and collection restore needs dedicated clusters                                                                                                            | The dialog offers "Restore entire snapshot" only. **Confirm**              |
| Effect on the target     | A cluster-level restore **deletes all existing data on the target cluster** first, and the target is unavailable during the restore. Indexes are restored with the data                                                      | Read the destination name twice before confirming                          |
| Version rule             | The target must run the same major version with an equal or higher minor version, or the next major version. Flex versions cannot be chosen                                                                                  | Record the source and target versions                                      |
| Region                   | The target should be in the same cloud provider region as the snapshot, for speed                                                                                                                                            | Record both regions                                                        |
| Not available on Flex    | No point-in-time restore and no on-demand snapshot. Data written since the last snapshot is lost in a restore, up to about a day                                                                                             | Nothing to confirm. The exposure is accepted in TD-041                     |
| Download                 | The restore API for Flex lists a `DOWNLOAD` delivery type (a compressed snapshot, by link)                                                                                                                                   | Whether the console offers it. A link is a secret (section 9). **Confirm** |
| Roles                    | Starting a restore needs `Project Backup Recovery Operator`, `Project Backup Manager`, or `Project Owner`. A restore into another project needs the permission in both projects                                              | Who holds these roles. **Confirm**                                         |
| Database users and lists | Database users and the network access list belong to the project, not to the snapshot. A restored cluster starts without the production users                                                                                | Create new users for the copy (section 5)                                  |
| Command line tools       | On Free and Flex, these options are not supported: `mongorestore --restoreDbUsersAndRoles`, `--oplogReplay`, `--preserveUUID`, and `mongodump --dumpDbUsersAndRoles`. On Flex, neither tool can work on the `admin` database | Do not use these options (section 6)                                       |
| Names                    | A Flex database name is limited to 38 bytes, and a Flex cluster holds at most 100 databases                                                                                                                                  | `portfolio_production_restore_test` is 33 bytes, which fits                |

If the two retention statements cannot be reconciled with what the console shows, or the console offers no usable restore target, procedure A cannot be completed as written. Do not edit this document to hide that. Record it, use procedure B, and amend TD-041.

### 2.2 What the backup does not cover

- **Media.** Images live in Cloudinary. The database holds references to them. A restored database points at the same Cloudinary files, and Cloudinary's own recovery is outside this milestone.
- **Secrets and settings of the host.** They exist only in the platform's settings and the owner's password manager (TD-046). A restore does not bring them back.
- **Changes since the last snapshot.** Up to about a day of changes on Flex.
- **Visitor messages.** Backups will hold them once messages exist, so a backup is as sensitive as the live data (TD-041, `DATABASE_DESIGN.md` P-7). At M6.5 the database holds only the owner account and the settings, so this milestone cannot prove that a larger content set restores. The test is repeated with real content in M14.3.

### 2.3 Manual export (procedure B): the current strategy, and the fallback later

**Current strategy (Atlas Free).** Procedure B is the backup. Run it before every release listed in section 11, before any bulk change to the data, and weekly. Keep each export for at least 7 days (the retention rule of TD-041). Nothing runs it automatically, so everything written since the last export is lost in a disaster. The loss window is the time since the last export.

**Fallback after a move to Flex.** Procedure B stays as the fallback. Use it when the retention or the restore target of procedure A cannot be confirmed, when the tier changes, and **before deleting any cluster** (deleting a cluster deletes its snapshots). Daily is the cadence that matches the native snapshot, and if procedure B ever stays the main backup, automating it is a separate task. M6.5 builds no automation, adds no dependency, and puts no database credential into CI.

## 3. Names used in this document

The production database is `portfolio_production` (TD-050). The milestone request used `portfolio-platform` as an example name. The repository's own name is used here, so the commands match the production configuration. The database on Atlas Free today may carry another name, such as a development name. Procedure B works on whichever database is in use: write that name wherever `portfolio_production` appears in `--db`, `--nsFrom`, and the checks, keep `portfolio_production_restore_test` as the copy's name, and record the name in section 12. The name `portfolio_production` applies from the first production deployment.

| Item                                   | Name                                                                 |
| -------------------------------------- | -------------------------------------------------------------------- |
| Production database                    | `portfolio_production`                                               |
| Production application user            | `<app-user>` (`readWrite` on `portfolio_production` only, TD-050)    |
| Collections at M6.5                    | `users`, `settings` (the models `User` and `Setting`)                |
| Fixed document identifiers             | User `000000000000000000000001`, Setting `000000000000000000000002`  |
| Restore target, procedure A            | A separate cluster, `<restore-cluster>`, which is emptied by the job |
| Database name inside that cluster      | `portfolio_production` (a snapshot restores the whole cluster)       |
| Restore database, procedure B          | `portfolio_production_restore_test`                                  |
| Restore user (temporary)               | `restore_test`, `readWrite` on the restore database only             |
| Throwaway environment file for the app | `~/restore-test.env`, outside the repository, mode 600               |

The fixed identifiers come from `server/src/modules/users/users.model.ts` and `settings.model.ts`. There is one User and one Setting by design, so a count other than 1 is a failure.

## 4. Before you start

1. The database under test holds the owner account and the settings (runbook section 5, `create-owner`). For procedure B that is the current Atlas Free database. For procedure A it is the production Flex cluster, once it exists.
2. Procedure A only: the cluster is more than 24 hours old, so at least one snapshot exists. For the retention check, it is more than 7 days old.
3. You hold a project role that can start a restore (section 2.1), and the Atlas account has a second factor.
4. Tools on your machine: `mongosh`, and for procedure B the MongoDB Database Tools (`mongodump`, `mongorestore`). Node 24 and a checkout of the commit under test, for section 8. Check `node --version` and `mongodump --version`.
5. Record the date, your name, the commit hash, the cluster tier, region, and MongoDB version (section 12).
6. **The production cluster is never the destination of a restore.** In procedure A the destination is emptied and replaced. Choose the destination from the list slowly, and type its name at the confirmation only after reading it twice.

Keep a clock in view. The time of each step goes into the record.

## 5. Procedure A: Atlas Flex snapshot restore

This is the production path (TD-041), for when production runs on Flex. It cannot be used on Atlas Free, which has no snapshots to restore, and it has not been run. The console wording below follows MongoDB's documentation and may differ slightly on the day. Where it differs, record what you saw.

1. **Prepare a separate target.** Preferably in a **separate Atlas project** (for example `portfolio-restore-test`), so that its access list and its users are separate from production. Create an empty cluster there in the same cloud provider region as the production cluster. Use Flex if the restore dialog offers it as a target. If it does not, use the smallest M10 cluster for the test only, note the hourly cost, and delete it in section 10. Record tier, region, and version.
2. **Find the snapshot.** In the production project, open Backup in the sidebar and open the production cluster. Record how many snapshots are listed and the date of the oldest and the newest (this is the retention evidence). Choose the **latest** snapshot. If it carries the warning icon of a fallback snapshot, do not use it for the test. Record that, and use the next one.
3. **Start the restore.** Actions, Restore, "Restore entire snapshot", Continue. Choose the target project and the target cluster from step 1. The production cluster must show only as the Source. Type the destination cluster's name where asked. Record the time you start (UTC).
4. **Wait.** Watch the job in the console until it is complete. With the Atlas CLI the same job can be watched with `atlas backups restores watch <restoreJobId>`. Record the finish time (UTC) and the duration. The target is unavailable while the job runs.
5. **Give the copy its own access.**
   - Network: add only your current address to that project's access list, with an expiry. Never `0.0.0.0/0`.
   - User: create `restore_test` with a password from `openssl rand -hex 24`, role `readWrite` on `portfolio_production` only, scoped to the restore cluster only, with an expiry if the console offers one. The production user `<app-user>` must not be able to reach the copy.
6. **Verify the data** with section 7, using the connection string of the restore cluster.
7. **Verify the application** with section 8.
8. **Clean up** with section 10, the same day.

If the console offers a `DOWNLOAD` delivery, a downloaded snapshot can also be opened on a local MongoDB of the same major version. That path was not checked by this work and is not part of the procedure. If it is used, treat the downloaded files and the link as secrets (section 9), and record it as a deviation.

## 6. Procedure B: `mongodump` and `mongorestore` fallback

Use it in the cases of section 2.3. While the database is on Atlas Free, read "production" in this procedure as "the Atlas Free database in use". The platform's outbound ranges (Render) apply only once a production deployment exists. It restores into a **separate database name**, and the production database is only read.

**Where to restore.** Prefer a throwaway local MongoDB 8.0 on `127.0.0.1` with access control on, set up as the README shows for the development database (`Development database with a least-privilege account`), with its data directory outside the repository, for example `~/mongodb/restore-test`, and a user `restore_test` with `readWrite` on `portfolio_production_restore_test`. A second Atlas cluster as in procedure A also works. Restoring into the production cluster under another database name is possible but not recommended: the production user cannot read the new database without a privilege change on production, and a mistake in the target name would touch the production cluster.

**Password handling.** The tools prompt for the password when the connection string has a user name and no password. That keeps it out of the shell history and the process list. Check that your version prompts before relying on it. If it does not, stop. Do not put the password into the command.

1. **Workspace outside the repository.**

   ```sh
   umask 077
   mkdir -p ~/portfolio-backups && cd ~/portfolio-backups
   ```

2. **Allow your address, briefly.** In the production project's network access list, add your current address with an expiry. Remove it in step 5 even if the expiry exists. The Render ranges stay as they are.
3. **Export the production database.** The connection string is the Atlas string for `<app-user>` without the password, and without a database name (the database is chosen with `--db`).

   ```sh
   STAMP=$(date -u +%Y%m%dT%H%M%SZ)
   time mongodump \
     --uri="mongodb+srv://<app-user>@<production-cluster-host>/?authSource=admin" \
     --db=portfolio_production \
     --archive="portfolio_production-${STAMP}.archive.gz" --gzip
   ```

   Expected: one line per collection in the form `done dumping portfolio_production.users (1 document)`, and the same for `settings`, then exit code 0. Record the counts.

4. **Check the archive can be read, and fingerprint it.** `--dryRun` reads the archive and imports nothing.

   ```sh
   mongorestore --archive="portfolio_production-${STAMP}.archive.gz" --gzip --dryRun
   sha256sum "portfolio_production-${STAMP}.archive.gz"
   ```

5. **Close the network path.** Remove your address from the production access list. Then move an **encrypted** copy of the archive to storage outside the platform (section 9). Do not leave the plain archive in a synced or shared folder.
6. **Restore into a separate database.** The namespace options change the name on the way in, so nothing is written to `portfolio_production`. Do not add `--drop`. Do not use the unsupported options of section 2.1.

   ```sh
   time mongorestore \
     --uri="mongodb://restore_test@127.0.0.1:27017/?authSource=admin" \
     --archive="portfolio_production-${STAMP}.archive.gz" --gzip \
     --nsFrom='portfolio_production.*' --nsTo='portfolio_production_restore_test.*'
   ```

   Expected: the documents of both collections restored and `0 document(s) failed to restore`. Record both numbers and the `real` time of each command. Adjust `authSource` and the host to your target.

7. **Verify the data** with section 7, using the restore database `portfolio_production_restore_test`.
8. **Verify the application** with section 8, with the database name in `DATABASE_URL` set to `portfolio_production_restore_test`.
9. **Clean up** with section 10.

## 7. Data verification checklist

Connect to the copy with `mongosh`. The tool prompts for the password. Use `portfolio_production` for procedure A and `portfolio_production_restore_test` for procedure B.

```sh
mongosh "mongodb+srv://restore_test@<restore-cluster-host>/<restore-database>?authSource=admin"
```

Every query below prints a name, a count, or a boolean. None prints an email address, a hash, or a text field, so the output may be copied into the record.

| #   | Check                          | Query in `mongosh`                                                                                                                                                                                                                                        | Expected                                                                                                 |
| --- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| V1  | The collections exist          | `db.getCollectionNames().sort()`                                                                                                                                                                                                                          | `[ 'settings', 'users' ]` (more only after M7)                                                           |
| V2  | One User, one Setting          | `db.users.countDocuments({})` and `db.settings.countDocuments({})`                                                                                                                                                                                        | `1` and `1`                                                                                              |
| V3  | The fixed identifiers          | `db.users.countDocuments({ _id: ObjectId('000000000000000000000001') })` and `db.settings.countDocuments({ _id: ObjectId('000000000000000000000002') })`                                                                                                  | `1` and `1`                                                                                              |
| V4  | The User is complete           | `db.users.countDocuments({ email: { $type: 'string', $ne: '' }, passwordHash: { $regex: '^\\$argon2id\\$' }, failedSignInCount: { $type: 'number' }, sessionsValidFrom: { $type: 'date' }, createdAt: { $type: 'date' }, updatedAt: { $type: 'date' } })` | `1` (the hash is Argon2id text, never printed)                                                           |
| V5  | The Setting is complete        | `db.settings.countDocuments({ ownerName: { $type: 'string', $ne: '' }, headline: { $type: 'string', $ne: '' }, contentAreaChanges: { $type: 'array' }, createdAt: { $type: 'date' }, updatedAt: { $type: 'date' } })`                                     | `1`                                                                                                      |
| V6  | The indexes were restored      | `db.users.getIndexes().map(i => ({ name: i.name, unique: i.unique, collation: i.collation && i.collation.locale + '/' + i.collation.strength }))`                                                                                                         | `_id_`, and `email_1` with `unique: true`, `en/2`                                                        |
| V7  | The dates are plausible        | `db.users.findOne({}, { _id: 0, createdAt: 1, updatedAt: 1 })` and the same for `settings`                                                                                                                                                                | `createdAt` is on or after the owner creation (M6.4) and `updatedAt` is not later than the snapshot time |
| V8  | Procedure B only: counts agree | The `mongodump` and `mongorestore` summaries of section 6                                                                                                                                                                                                 | Same document counts, and `0 document(s) failed`                                                         |

**Limits of this check.** A snapshot can be up to about a day older than production, so `updatedAt` and counters such as `failedSignInCount` may differ from production's current values. Comparing against production needs a read query on production and therefore a temporary access-list entry. Do it only if a result is in doubt, and remove the entry afterwards. V4 proves that the hash is present and has the expected format. It does not prove that the password still verifies, which is why section 8 includes a sign-in.

## 8. Application verification against the copy

The goal: the real server code starts against the copy, connects, builds the indexes of both models, and reads the restored User and Setting. The copy is a different database, so a mistake here must not reach production.

1. **Make a throwaway environment file outside the repository.**

   ```sh
   umask 077
   : > ~/restore-test.env
   ```

   Put these names into it with a text editor, not with `echo` (a command line would end up in the shell history):

   | Variable                                                      | Value for the test                                                                                                                                            |
   | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | `NODE_ENV`                                                    | `development`. Production mode refuses requests that did not arrive over HTTPS (`secure-transport.ts`), and this run is plain local HTTP                      |
   | `PORT`                                                        | `5099`                                                                                                                                                        |
   | `SITE_URL`                                                    | `http://localhost:5099`                                                                                                                                       |
   | `DATABASE_URL`                                                | The string of the **copy**, with the user `restore_test`, the copy's database name in the path, and its password                                              |
   | `ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET`                 | Two new values from `openssl rand -hex 32`. Never the production secrets, so a test session means nothing on production                                       |
   | `CLOUDINARY_CLOUD_NAME`, `_API_KEY`, `_API_SECRET`, `_FOLDER` | Any non-empty placeholder such as `restore-test`. The server only checks that they are not empty, and this run does no media work. Never the real credentials |

2. **Build the server** if `server/dist` is not current: `npm --prefix server run build`.
3. **Start it against the copy**, from the `server` folder. The flag reads the file and keeps the values off the command line.

   ```sh
   cd server
   node --env-file="$HOME/restore-test.env" dist/index.js
   ```

   Expected in the JSON log lines, in this order: `server_starting`, `database_connecting`, `database_connected` with `database` equal to the **copy's** name (read it: this is the proof that production is not in use), `database_indexes_ready` with `models` equal to the number of registered models (2 at M6.5: User and Setting), then `server_listening` on port 5099. Not expected: `database_index_failed`, `database_connection_failed`, `startup_failed`. Record the lines, without any connection string.

4. **Check that both models read the copy**, in a second terminal, from the `server` folder. `create-owner` refuses before it asks anything when a User or a Setting exists, and changes nothing.

   ```sh
   node --env-file="$HOME/restore-test.env" dist/ops.js create-owner
   echo "exit code: $?"
   ```

   Expected: `Setup was refused: an owner account and the settings already exist. Nothing was changed.` and exit code **6**. This shows that `UserModel` and `SettingModel` found the restored documents. Exit code 9 means the input is not a terminal. Exit code 0 means the copy had **no** owner: stop, because the restore is wrong, and answer no prompt.

5. **Optional: sign in against the copy.** This is the only step that proves the restored password hash still verifies. Build the client (`npm --prefix client run build`), open `http://localhost:5099/admin/sign-in`, and sign in with the real owner credentials, typed into the form and nowhere else. Expected: the account area opens. The session cookies are `Secure`, and browsers differ on cookies for plain `localhost`. If your browser refuses them, record that, and do not weaken a setting to get around it. Never send the password with `curl` or any command line.
6. **Stop the server** with Ctrl+C. Expected: `shutdown_started`, `shutdown_completed`, `database_closed`.
7. **Delete the environment file** and read section 10.

This verifies the connection, the start, and the two models. It does not run the test suites against the copy. The suites use their own in-memory MongoDB and never touch a real database.

## 9. Access protection

Backups hold the same data as the live database, so they follow the same rules (TD-041, TD-046, TD-050, SA-3, SA-12). Each row says how it is verified. All are **Not verified** until the real account exists and somebody checks them.

| #   | Rule                                                                                                                                                             | How to verify                                                                                                                                                                                                                                                                                                |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| S1  | The Atlas account has a second factor and one owner (TD-050)                                                                                                     | Account security page. Record yes or no                                                                                                                                                                                                                                                                      |
| S2  | Only the owner holds a backup role. Anyone who can start a restore or download a snapshot can read all data                                                      | Project access list of members and roles. Record the list of roles, not the people                                                                                                                                                                                                                           |
| S3  | The production access list holds only the platform's outbound ranges. Never `0.0.0.0/0`. A personal address is added only with an expiry and removed afterwards  | Network access page before and after each test. Record both                                                                                                                                                                                                                                                  |
| S4  | The production application user has `readWrite` on `portfolio_production` only, scoped to the production cluster, and cannot reach the restore copy              | Database access page, user detail. Try a connection with it to the copy: it must fail                                                                                                                                                                                                                        |
| S5  | The restore copy is in a separate project, or has its own scoped user and an expiring access entry. It has no public access                                      | Project and cluster pages. Record where the copy lived                                                                                                                                                                                                                                                       |
| S6  | No credential is committed. `.env` files are ignored, and this procedure holds only placeholders                                                                 | `git grep -n -E 'mongodb(\+srv)?://[^<[:space:]]+:[^<@[:space:]]+@' -- .` matches only known fake values: one comment in `server/src/config/configuration.ts` and test fixtures in `*.test.ts` files. Any other match is a leak to investigate. Also `git ls-files '*.env*'` lists only `.env.example` files |
| S7  | Secrets come from environment variables or a hidden prompt, never from the command line. The restore test uses its own secrets and a file outside the repository | Shell history has no password. The file is mode 600 and is deleted (section 10)                                                                                                                                                                                                                              |
| S8  | An export file is encrypted, stored outside the repository and outside the platform, readable by the owner only, and its plain copy is deleted after use         | `ls -l` of the folder shows mode 700 and 600. The stored copy is encrypted. Record where, not the path of any secret                                                                                                                                                                                         |
| S9  | A snapshot download link is a secret. It expires, is used once, and is never pasted into a chat, an issue, or a commit                                           | Record that none was created, or when it expired                                                                                                                                                                                                                                                             |
| S10 | The restore copy is deleted the same day (section 10)                                                                                                            | The cluster list and the user list no longer show it                                                                                                                                                                                                                                                         |

Until a production deployment exists, S3 to S5 apply to the Atlas Free project in use, and the rule against `0.0.0.0/0` applies there too.

The repository's `.gitignore` ignores `.env` files, `dist/`, and logs. It does **not** list dump or archive files, so an export placed inside the checkout could be committed by accident. Keep exports outside the checkout, as in section 6. Adding patterns for them is a small change that M6.5 does not make.

## 10. Cleanup

Do all of it the same day, and tick each item in the record.

| #   | Step                                                                                                                                                  |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | The test server is stopped, and no `node` process of the test remains                                                                                 |
| C2  | `~/restore-test.env` is deleted (`rm`), and the two test secrets exist nowhere else                                                                   |
| C3  | Procedure A: the restore cluster is deleted (type its name and read it twice). If a separate project was made only for the test, delete it too        |
| C4  | Procedure B: `mongosh`, `use portfolio_production_restore_test`, `db.dropDatabase()`, or the local data directory `~/mongodb/restore-test` is deleted |
| C5  | The user `restore_test` and every temporary access-list entry are removed, including your own address on the production list                          |
| C6  | The plain export is deleted. Only the encrypted copy remains outside the platform, or none if no export is to be kept                                 |
| C7  | The console shows only the production cluster, and its access list and users are unchanged from before the test                                       |
| C8  | The production cluster still answers: the server's log shows no `database_connection_error`, and the site is up                                       |

Deleting the **restore** cluster deletes its snapshots, which is intended. Deleting the **production** cluster deletes its snapshots too. That is why section 2.3 requires an export first, and why the name is typed only after it is read.

## 11. Restore test schedule

A restore is tested at every point where the database or the data could have changed in a way the last test did not cover. "Within this release cycle" means after the previous release tag (`IMPLEMENTATION_ROADMAP.md`, Final Deliverable 7).

| When                                                                                | What                                                                                                  | Evidence                                               |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| M6.5, before checkpoint CP-4                                                        | The first test, this procedure, owner and settings only                                               | Record RT-001 (section 12)                             |
| M14.3                                                                               | Repeat with real content, and record the result and the time (TD-041)                                 | A new record                                           |
| Before Alpha `v0.9.0-alpha.1`, Beta `v0.9.0-beta.1`, RC `v1.0.0-rc.1`, and `v1.0.0` | Confirm that a backup exists, and that a restore was tested in this release cycle. If not, test first | A new record, or a pointer to the record of this cycle |
| After a change of database tier, cluster, region, or MongoDB major version          | A new test, because the backup mechanism or the restore target may differ                             | A new record                                           |
| Before deleting any cluster                                                         | An export (procedure B) and a check that it can be read (`--dryRun`)                                  | The checksum in the record                             |

A release that cannot show a restore test inside its cycle is not cut.

## 12. Restore test record

Copy this section for each test and number it (RT-001, RT-002, and so on). Fill a field only with what was observed. Leave `Not run` where nothing happened. Do not write an email address, a password, a hash, a connection string, a snapshot link, or the content of a document into it.

### RT-001

**Outcome: NOT RUN.** Nobody has performed this test. This line changes only after the steps of section 5 or 6 were actually carried out.

| Field                                          | Value   |
| ---------------------------------------------- | ------- |
| Date (UTC)                                     | Not run |
| Performed by                                   | Not run |
| Procedure (A snapshot, B export)               | Not run |
| Commit under test                              | Not run |
| Source cluster: tier, region, version          | Not run |
| Snapshots listed: count, oldest, newest        | Not run |
| Snapshot used (its timestamp)                  | Not run |
| Retention of at least 7 days shown             | Not run |
| Target: project, tier, region, version         | Not run |
| Database name of the copy                      | Not run |
| Documentation conflicts resolved (section 2.1) | Not run |

**Time taken** (all UTC, from the console and the shell, not estimated):

| Moment                                           | Time    |
| ------------------------------------------------ | ------- |
| Restore requested (A) or export started (B)      | Not run |
| Restore job complete (A) or restore finished (B) | Not run |
| Restore duration                                 | Not run |
| First successful connection to the copy          | Not run |
| Data verification (section 7) finished           | Not run |
| Application verification (section 8) finished    | Not run |
| Cleanup (section 10) finished                    | Not run |
| Total, start to cleanup                          | Not run |

**Data verification (section 7):**

| #   | Result  | Observed |
| --- | ------- | -------- |
| V1  | Not run |          |
| V2  | Not run |          |
| V3  | Not run |          |
| V4  | Not run |          |
| V5  | Not run |          |
| V6  | Not run |          |
| V7  | Not run |          |
| V8  | Not run |          |

**Application verification (section 8):**

| #   | Check                                                    | Result  | Observed |
| --- | -------------------------------------------------------- | ------- | -------- |
| P1  | Server starts, `database_connected` names the copy       | Not run |          |
| P2  | `database_indexes_ready` with the expected model count   | Not run |          |
| P3  | `server_listening`, no `startup_failed`                  | Not run |          |
| P4  | `create-owner` refuses with exit code 6, nothing changed | Not run |          |
| P5  | Sign-in against the copy (optional)                      | Not run |          |
| P6  | Graceful stop: `shutdown_completed`, `database_closed`   | Not run |          |

**Access protection (section 9):**

| #   | Result  | #   | Result  |
| --- | ------- | --- | ------- |
| S1  | Not run | S6  | Not run |
| S2  | Not run | S7  | Not run |
| S3  | Not run | S8  | Not run |
| S4  | Not run | S9  | Not run |
| S5  | Not run | S10 | Not run |

**Cleanup (section 10):**

| #   | Result  | #   | Result  |
| --- | ------- | --- | ------- |
| C1  | Not run | C5  | Not run |
| C2  | Not run | C6  | Not run |
| C3  | Not run | C7  | Not run |
| C4  | Not run | C8  | Not run |

**Deviations from the procedure:** none recorded, because the procedure has not been performed.

**Procedure followed exactly as written:** Not run. If a step had to change, correct this document first, then repeat the test.

**Decision:** Not run. Allowed values: `Passed` (every check passed and the cleanup is complete), `Failed` (name the first failing check and the cause), `Passed with deviations` (list them, and amend TD-041 or this document).

## 13. Open limits

- **No restore has been run.** The Definition of Done of M6.5 is open until RT-001 is filled from a real run.
- **No production deployment or Flex cluster exists yet.** The current database is on Atlas Free. The database tasks of M6.3 and the deployment checks of M6.4 are open in the roadmap and in `DEPLOYMENT_RUNBOOK.md`. The Flex procedure (A) depends on them.
- **Today there is no managed backup.** On Atlas Free the only backup is the manual export. This work exported nothing and scheduled nothing.
- **Two statements of MongoDB's documentation disagree** about the number of Flex snapshots and about restoring to a Flex target. The console decides. Until then, the retention of 7 days and procedure A are assumptions.
- **No point-in-time restore on Flex.** Up to about a day of changes can be lost.
- **The first test covers little data** (one User and one Setting). M14.3 repeats it with real content.
- **Media are outside the backup.** Cloudinary holds the image files.
- **Automation is not built.** Procedure B is manual. No scheduled export exists.
- **Tool behavior is documented, not run here.** The commands follow MongoDB's documentation and the repository's code. They were not executed against MongoDB in this work, because no MongoDB server or Atlas access was available to it.
