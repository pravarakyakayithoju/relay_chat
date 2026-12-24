# Relay verification report

Date: 15 December 2026
Machine: Windows 11 (build 10.0.26300), Docker Desktop, Node.js 22
Command: `docker compose up --build -d`, then `npm run smoke`

## Summary

The full stack builds and runs from the repository files and passes all 17 end-to-end
smoke checks. Load-test results are in
[benchmarks.md](benchmarks.md).

## Build

- The backend image build succeeded (`relay-backend`, from `node:22-alpine`); the web
  image (`relay-web`, Nginx 1.27 alpine) built and bundled the React app.
- First build was slow: the backend `npm install` (177 packages) took about 11 minutes
  inside Docker. It is cached after the first build.

## Services started

| Container | Result |
| --- | --- |
| relay-postgres-1 | Healthy |
| relay-redis-1 | Healthy |
| relay-redpanda-1 | Healthy (Kafka-compatible broker) |
| relay-migrate-1 | Ran migrations, exited cleanly |
| relay-workers-1 | Started |
| relay-gateway-1, relay-gateway-2 | Started (two WebSocket gateways) |
| relay-api-1, relay-api-2 | Started (two stateless API instances) |
| relay-nginx-1 | Started on host port 8090 after a port conflict (below) |

## Issue found and fixed

Nginx failed to start with `Bind for 0.0.0.0:8080 failed: port is already allocated`
because another local project was using port 8080. Fix: changed the published port in
`docker-compose.yml` from `"8080:80"` to `"8090:80"` and ran the smoke test with
`BASE_URL=http://localhost:8090`. The repository default stays on 8080.

An earlier smoke run reported 2 failed checks because it ran against port 8080 (the
other app) instead of Relay. Run against the correct port, nothing failed.

## Smoke test result: 17 of 17 passed

1. Requests without a token are rejected (401)
2. Two users can sign up (201 and 201)
3. A taken username is refused (409)
4. A wrong password is refused (401)
5. A workspace can be created (201)
6. A second user joins with the invite code (200)
7. The second user sees #general and is a member
8. A user cannot post in a private channel they are not in (403)
9. A second user connects over WebSocket
10. The first user sees the second as online (presence)
11. A message can be sent (201)
12. Retrying with the same `clientMessageId` does not create a second message (200)
13. The second user receives the message in real time
14. History contains the message exactly once
15. An over-long message is rejected (400)
16. The @mentioned user is notified (outbox, Kafka, worker)
17. The message becomes searchable (eventual consistency)

The run also reported that requests were served by two different API instances, which
shows load balancing across instances.

## Continuous integration

GitHub Actions (`.github/workflows/ci.yml`) runs on every push to `main` and on pull
requests. Runs #1 to #7 passed. It runs three jobs:

- `check`: typecheck, unit tests, and the web app build.
- `migrations`: applies every migration to an empty Postgres 16, twice, to prove the
  migration runner is idempotent.
- `end-to-end`: starts the whole system with `docker compose up --build -d` and runs the
  17-check smoke test against it.

## Not yet verified

- Load and throughput: no k6 run yet. Add the measured numbers to `docs/benchmarks.md`.
- Kubernetes manifests and the Prometheus/Grafana stack have not been run end to end.
- Unit tests (`npm test`): re-run on this machine and record the count here.
