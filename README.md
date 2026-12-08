# Wiremit Transfer Service

[![CI](https://github.com/DonaldMkz/wiremit-transfer-service/actions/workflows/ci.yml/badge.svg)](https://github.com/DonaldMkz/wiremit-transfer-service/actions/workflows/ci.yml)

This is my submission for the Wiremit Graduate Trainee Engineering practical.
Customers can send a demo USD transfer to a saved recipient, view their transfers
and cancel one while it is still pending. No real money is moved.

Built with TypeScript, Node.js 26, Express, PostgreSQL 16, Zod and Decimal.js.
The frontend uses plain HTML, CSS and JavaScript.

## My focus

My strongest area is **backend development, followed by frontend development**.
For this practical, I focused on getting the transfer rules right: checking input,
calculating fees, making sure recipients belong to the right customer and handling
cancellation safely. I used Express and direct SQL to keep the code easy to follow,
and tested the API against PostgreSQL.

I also added a small frontend so the service can be tried in a browser. It uses
dark teal and green inspired by Wiremit's website. The page calls the API rather
than calculating fees itself.

## Start with Docker

Install Docker with Compose and start Docker Desktop. Run this from the project
folder:

```bash
docker compose up --build --detach --wait
```

Once the containers are ready, open <http://localhost:3000>.
You can also open <http://localhost:3000/health> to check the database connection.
It should return `{"status":"ok"}`.

A fresh database comes with 3 fictional customers, 4 recipients and 10 transfers.
Each recipient belongs to one customer, so the recipient list changes when you
select a different customer.

### Try the interface

1. Select a customer and one of their saved recipients.
2. Enter an amount between $10 and $1,000, then click **Create transfer**.
3. Check the receipt. For $100.50, the fee is $3.02 and the total is $103.52.
4. Click **View transfer history** to see transfers or filter by status.
5. Click a recipient's name in the history to view that transfer's details.
6. Click **Cancel** on a pending transfer and confirm the cancellation.

History stays hidden until requested and closes when you switch customers.
There is no separate frontend server or build command.

If you change the code or frontend files, run the startup command again to rebuild
the image. Press **Ctrl + F5** if the browser still shows the old version.

To view API logs or stop the service:

```bash
docker compose logs api
docker compose down
```

This stops the containers without deleting your data. The schema and sample data
only load when the database volume is first created. To start over, you can run
`docker compose down --volumes` and start the service again, but this permanently
deletes the transfers stored in this project's database.

## Configuration and local development

The default Docker settings are enough to try the project locally. If you want to
change them, copy `.env.example` to `.env` and edit that file. The credentials in
the example are for local use only. Never commit real credentials.

- `PORT`: browser/API port; defaults to `3000`.
- `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`: Compose database settings.
- `DATABASE_URL`: database connection when running Node.js outside Docker.
- `TEST_DATABASE_URL`: separate database connection for integration tests.

Compose connects to the database internally using `POSTGRES_*` and hostname `db`,
not the local `DATABASE_URL`. Use URL-safe example credentials. Changing these
settings does not change credentials already stored in an existing database volume.
Only the API is exposed on localhost; the database has no published host port.

To run without Docker, install Node.js 26, prepare a PostgreSQL database using
`database/schema.sql` and `database/seed.sql`, and set `DATABASE_URL` in `.env`.
Then run `npm ci` and `npm run dev`. For compiled code, run `npm run build`,
then `npm start`.

## API

| Endpoint                       | Purpose                                                    |
| ------------------------------ | ---------------------------------------------------------- |
| `GET /health`                  | Check database connectivity                                |
| `GET /customers`               | List customers and their saved recipients for the frontend |
| `POST /transfers`              | Create a pending transfer                                  |
| `GET /transfers/:id`           | View one transfer                                          |
| `PATCH /transfers/:id/cancel`  | Cancel a pending transfer                                  |
| `GET /customers/:id/transfers` | List newest first; optional `?status=PENDING` filter       |

Statuses are `PENDING`, `PAID`, `FAILED` and `CANCELLED`.
Creation returns `201`. Invalid input returns `400`, missing transfers return
`404`, and cancelling a non-pending transfer returns `409`.
A failed health check returns `503`.

Creation accepts only `customerId`, `recipientId` and `amount`. IDs can be positive
safe integer numbers or digit strings within PostgreSQL's BIGINT range. Amounts
can be numbers or plain decimal strings with at most two decimal places. Returned
IDs and money values are strings. Fees, totals and status are set by the server.

### Try the API in PowerShell

List the IDs first. Replace the example IDs below with a matching customer and
recipient from your database:

```powershell
docker compose exec db psql -U wiremit -d wiremit -c "SELECT id, full_name FROM customers; SELECT id, customer_id, full_name FROM recipients;"

$baseUrl = 'http://localhost:3000'
$created = Invoke-RestMethod -Method Post -Uri "$baseUrl/transfers" -ContentType 'application/json' -Body '{"customerId":"1","recipientId":"1","amount":"100.50"}'
$created
Invoke-RestMethod "$baseUrl/transfers/$($created.id)"
Invoke-RestMethod "$baseUrl/customers/1/transfers?status=PENDING"
Invoke-RestMethod -Method Patch "$baseUrl/transfers/$($created.id)/cancel"
```

This invalid amount should return `400` (PowerShell displays an error response):

```powershell
Invoke-RestMethod -Method Post -Uri "$baseUrl/transfers" -ContentType 'application/json' -Body '{"customerId":"1","recipientId":"1","amount":"9.99"}'
```

## Tests and checks

Install Node.js 26, then run:

```bash
npm ci
npm test
```

This runs unit, HTTP error and frontend interaction tests. **Database integration
tests are skipped unless `TEST_DATABASE_URL` is set.**

For the full suite, start a disposable test database in PowerShell. Port 55432
must be available:

```powershell
docker run --detach --rm --name wiremit-tests --publish 127.0.0.1:55432:5432 --env POSTGRES_USER=wiremit --env POSTGRES_PASSWORD=wiremit_test_local --env POSTGRES_DB=wiremit_test postgres:16
docker exec wiremit-tests pg_isready -U wiremit -d wiremit_test
```

Wait until the second command reports `accepting connections`. Then run:

```powershell
$env:TEST_DATABASE_URL = 'postgresql://wiremit:wiremit_test_local@127.0.0.1:55432/wiremit_test'
npm test
npm run typecheck
npm run lint
npm run format:check
npm run build
```

Clean up the test database afterwards:

```powershell
docker stop wiremit-tests
Remove-Item Env:TEST_DATABASE_URL
```

Tests require the database name `wiremit_test`. Each integration run creates and
removes its own random schema. Never use the application database for testing.

The tests cover fees, all the required endpoints, invalid input, recipient
ownership, history filters and ordering. They also check what happens when two
requests try to cancel the same transfer. The frontend tests use jsdom, so they
check behaviour but do not replace trying the page in a real browser.
GitHub Actions runs these checks, including integration tests, on pushes and
pull requests. See `.github/workflows/ci.yml`.

## Reporting queries

Run the three queries in PowerShell:

```powershell
Get-Content -Raw database/queries.sql | docker compose exec -T db psql -U wiremit -d wiremit
```

They show pending transfers older than one hour, this month's amount and fees
per customer (highest amount first), and customers who have never sent a transfer.
Use your own database user and name if you changed the defaults.

## Decisions and assumptions

- Transfers must be between $10 and $1,000. The fee is 3%, rounded half-up to two
  decimal places, with a $2 minimum. The total is the amount plus the fee.
- I used Decimal.js for calculations and `NUMERIC(10, 2)` in PostgreSQL to avoid
  floating-point issues with money. The original function used 30%, compared
  instead of assigning the minimum fee, and rounded to whole units.
- Recipient ownership is checked during the insert. A composite foreign key
  checks the same customer/recipient relationship in the database.
- Cancellation checks the status and updates it in one SQL statement. This stops
  two requests from both successfully cancelling the same transfer.
- Routes handle HTTP and validation; services handle the transfer logic and SQL.
  Query values use placeholders instead of being joined into SQL strings.
- Monthly totals include all statuses because the brief did not specify which
  ones to include. Month boundaries use the database timezone, UTC by default.
- Transfers with the same timestamp are sorted by descending ID. Invalid status
  filters and unknown query parameters are rejected.

## Limitations and next steps

This is a small demo, not a production payment system. It has no login or access
controls, real payment integration, duplicate-request protection, audit trail or
rate limiting. Customers and recipients come from the seed data; there are no
screens or endpoints to add them. History has no pagination, database changes are
not managed through migrations, and logging is basic.

Before using it for real transfers, I would add authentication and authorization,
idempotency keys to prevent duplicate submissions, and an audit trail. After that,
I would work on migrations, pagination and browser tests for layout and accessibility.
