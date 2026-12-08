# Wiremit Transfer Service

[![CI](https://github.com/DonaldMkz/wiremit-transfer-service/actions/workflows/ci.yml/badge.svg)](https://github.com/DonaldMkz/wiremit-transfer-service/actions/workflows/ci.yml)

A small USD transfer API built with TypeScript, Node.js 26, Express, PostgreSQL 16,
Zod and Decimal.js. It records transfers and supports cancellation; it does not
connect to a payment provider or move real money.

## Engineering focus

I focused on backend engineering, with database design and DevOps as secondary
areas. The main priorities were clear validation, accurate fees, database-enforced
recipient ownership, safe cancellation and tests against a real database. Express
and direct SQL keep the implementation small enough to explain and inspect.

## Start with Docker

Install Docker with Compose and start Docker Desktop. From the repository root:

```bash
docker compose up --build --detach --wait
```

Open <http://localhost:3000/health>; the response should be `{"status":"ok"}`.
There is no browser interface; the API returns JSON. Visiting `/` returns `404`.

Compose waits for PostgreSQL to become healthy before starting the API. On a fresh
database volume, it loads `database/schema.sql` followed by `database/seed.sql`:
three fictional customers, four recipients and ten transfers with varied statuses
and relative dates. PostgreSQL is accessible inside the Compose network, without
a published host port. The API is published on localhost only.

```bash
docker compose logs api
docker compose down
```

Stopping with `down` preserves the named database volume. Schema and seed scripts
do not run again on an existing volume. To deliberately delete this Compose
project's database and start fresh, run `docker compose down --volumes`, then the
startup command again. This permanently removes the stored transfers.

## Configuration

Docker runs with example local-development settings without a `.env` file.
To customize them, copy `.env.example` to `.env` (`Copy-Item .env.example .env` in
PowerShell). Local `.env` files are ignored by Git and excluded from Docker builds.

| Variable            | Purpose                                                        | Default                   |
| ------------------- | -------------------------------------------------------------- | ------------------------- |
| `PORT`              | Host API port in Compose; listening port when running directly | `3000`                    |
| `POSTGRES_USER`     | Compose database user                                          | `wiremit`                 |
| `POSTGRES_PASSWORD` | Compose database password, for local use only                  | `wiremit_local`           |
| `POSTGRES_DB`       | Compose application database                                   | `wiremit`                 |
| `DATABASE_URL`      | Required when running the API directly                         | Example in `.env.example` |
| `TEST_DATABASE_URL` | Separate database connection for integration tests             | Unset                     |

Compose constructs its API connection using `POSTGRES_*` and the internal hostname
`db`; it does not use the local `DATABASE_URL`. Use URL-safe local credentials for
this Compose configuration. Changing `POSTGRES_*` does not change an existing
database volume's users or passwords.

For development outside Docker, install Node.js 26 and npm, configure
`DATABASE_URL` for a separately running PostgreSQL database, and apply the schema
and seed there. Run `npm ci`, then `npm run dev`. For compiled execution, run
`npm run build`, then `npm start`. Startup validates settings and checks database
connectivity before accepting requests.

## API

| Method and path                | Result                                                                                                           |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `GET /health`                  | `200` if PostgreSQL responds, otherwise `503`                                                                    |
| `POST /transfers`              | Creates a `PENDING` transfer; `201` or `400` for invalid input                                                   |
| `GET /transfers/:id`           | Returns a transfer; `400` for an invalid ID or `404` if missing                                                  |
| `PATCH /transfers/:id/cancel`  | Cancels only `PENDING`; `400` for an invalid ID, `404` if missing, `409` for another status                      |
| `GET /customers/:id/transfers` | Returns newest first; optional `?status=PENDING` filter; `400` for invalid input or `404` for a missing customer |

Statuses are `PENDING`, `PAID`, `FAILED` and `CANCELLED` (case-sensitive). An existing
customer with no matching transfers receives `200` with `[]`.

Creation accepts only `customerId`, `recipientId` and `amount`. IDs may be positive
safe integer numbers or decimal digit strings within PostgreSQL's signed BIGINT
range. Amounts may be JSON numbers or plain decimal strings with at most two
decimal places. Returned IDs and money values are strings; `createdAt` is an ISO
timestamp. The server determines fees, totals and status.

The following PowerShell examples use the default port. Inspect the seeded IDs
first and replace `1` below if necessary:

```powershell
docker compose exec db psql -U wiremit -d wiremit -c "SELECT id, full_name FROM customers; SELECT id, customer_id, full_name FROM recipients;"

$baseUrl = 'http://localhost:3000'
$created = Invoke-RestMethod -Method Post -Uri "$baseUrl/transfers" -ContentType 'application/json' -Body '{"customerId":"1","recipientId":"1","amount":"100.50"}'
$created
Invoke-RestMethod "$baseUrl/transfers/$($created.id)"
Invoke-RestMethod "$baseUrl/customers/1/transfers?status=PENDING"
Invoke-RestMethod -Method Patch "$baseUrl/transfers/$($created.id)/cancel"
```

The example's fee is `"3.02"` and total is `"103.52"`. This invalid request should
report HTTP `400` (PowerShell displays an error response):

```powershell
Invoke-RestMethod -Method Post -Uri "$baseUrl/transfers" -ContentType 'application/json' -Body '{"customerId":"1","recipientId":"1","amount":"9.99"}'
```

JSON bodies are limited to 10kb. Malformed JSON returns `400`, oversized bodies
return `413`, and unexpected errors return a generic `500` without database details.
There are no endpoints for creating customers or recipients; use the seed data.

## Tests and checks

Install Node.js 26 and run `npm ci`. `npm test` runs the unit and HTTP error tests;
PostgreSQL integration tests are skipped unless `TEST_DATABASE_URL` is set.
For the full suite, start a disposable test database on an unused local port:

```powershell
docker run --detach --rm --name wiremit-tests --publish 127.0.0.1:55432:5432 --env POSTGRES_USER=wiremit --env POSTGRES_PASSWORD=wiremit_test_local --env POSTGRES_DB=wiremit_test postgres:16
docker exec wiremit-tests pg_isready -U wiremit -d wiremit_test
```

Wait until the readiness command reports `accepting connections`, then run:

```powershell
$env:TEST_DATABASE_URL = 'postgresql://wiremit:wiremit_test_local@127.0.0.1:55432/wiremit_test'
npm test
npm run typecheck
npm run lint
npm run format:check
npm run build
docker stop wiremit-tests
Remove-Item Env:TEST_DATABASE_URL
```

The test database must be named `wiremit_test`. Each integration run creates and
removes its own randomly named schema; it does not use the application tables.
Stopping the disposable container above removes its test data. Do not point tests
at an application database.

The full suite currently has 124 tests covering fees, all five endpoints, ownership,
invalid input, ordering, filtering, cancellation races and safe database-error
responses. Error-path HTTP tests mock database failures; integration tests execute
real PostgreSQL queries. `npm run test:watch` runs tests during development.

GitHub Actions runs on pushes and pull requests, using Node.js 26 and a fresh
PostgreSQL service database. It installs from the lockfile and runs the checks
above, including integration tests. See `.github/workflows/ci.yml`.

## Reporting queries

Run the three queries against the Compose database from PowerShell:

```powershell
Get-Content -Raw database/queries.sql | docker compose exec -T db psql -U wiremit -d wiremit
```

For Bash, use `docker compose exec -T db psql -U wiremit -d wiremit < database/queries.sql`.
These commands assume the default database user and name; substitute your settings
if customized. The reports show pending transfers older than one hour, current-month
amounts and fees per customer, and customers with no transfers.

## Decisions and assumptions

- Transfers are USD 10.00-1,000.00 inclusive. The fee is 3%, rounded half-up to two
  decimal places, with a USD 2.00 minimum. The total is amount plus fee.
- The original fee function used 30% instead of 3%, compared with `==` instead of
  assigning the minimum, and rounded to whole units. The replacement uses Decimal.js
  and validates the amount. PostgreSQL stores money as exact `NUMERIC(10, 2)` values.
- Creation checks recipient ownership inside `INSERT ... SELECT`. A composite
  foreign key also prevents mismatched customer-recipient pairs in the database.
  The database checks the fee range; the application enforces the exact formula.
- Cancellation uses one conditional update (`WHERE status = 'PENDING'`). PostgreSQL
  handles competing writes, so two cancellations cannot both succeed. A subsequent
  lookup distinguishes a missing transfer from a status conflict.
- SQL values use placeholders. Routes handle HTTP and validation; services contain
  business rules and database access. There is no ORM or separate repository layer.
- Monthly totals include all statuses because the brief did not specify a filter.
  Calendar boundaries use the database session timezone (UTC in the default setup).
  Only customers with transfers that month appear in the monthly totals.
- Equal history timestamps are ordered by descending ID. Status query parameters
  accept exactly one allowed value; unknown query parameters are rejected.

## Limitations and next improvements

The required database, fee calculation, API, Docker setup and CI workflow are
implemented. A browser interface is not included. Presentation preparation remains
a separate activity.

This prototype has no authentication, authorization, idempotency keys, audit trail,
rate limiting or real payment integration. Example database credentials and roles
are for local assessment use. History is not paginated, schema changes are not
managed through migrations, and logs are deliberately basic.

Before handling real money, I would prioritize access controls, duplicate-request
protection, auditability and better operational logging, followed by migrations,
pagination and production secret management. If assessment time allows, a small
browser page could demonstrate creating, viewing and cancelling transfers through
the existing API.
