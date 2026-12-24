# Benchmark log

Numbers measured with the scripts in `loadtests/`, following
`loadtests/README.md`. A result without its conditions cannot be compared with
anything, so the machine comes first.

## Environment

| | |
|---|---|
| Machine | Cloud VM with 2 CPU cores (Intel Xeon, 2.3 GHz) and 8 GB RAM |
| Software | Ubuntu 24.04, Node 22.24, PostgreSQL 16, Redis 7.0, Nginx 1.24, k6 2.4.0 |
| Setup | 2 API and 2 gateway processes behind Nginx, started directly instead of with Docker Compose. Rate limits raised as described in `loadtests/README.md` |
| Not running | Kafka and the background workers. Sending a message does not wait for them |
| Date | 25 December 2026 |
| Git commit | `8be075b`. Runs 5, 6, 8, 9, 10 and 12 also had the keep-alive fix described below |

The load generator, the databases and the app shared the same two cores, so
these numbers are lower than separate servers would give.

## Results: sending and reading messages

`k6 run -e VUS=300 loadtests/http.js`: 300 users for 1 minute 45 seconds,
including ramp-up and ramp-down. Latency covers every request, sign-ups included.

| # | What changed | Requests | Requests/s | p50 | p95 | p99 | Failed | History queries reaching Postgres |
|---|---|---|---|---|---|---|---|---|
| 1 | Baseline | 33,243 | 314 | 4.4 ms | 80 ms | 176 ms | 0 | 7,831 |
| 2 | Same again | 33,295 | 315 | 3.8 ms | 74 ms | 176 ms | 1 | 7,624 |
| 3 | History cache off | 32,910 | 311 | 4.9 ms | 115 ms | 242 ms | 0 | 24,158 |
| 4 | Same again | 33,085 | 313 | 5.3 ms | 95 ms | 202 ms | 0 | 24,285 |
| 5 | Cache on, keep-alive fix | 33,092 | 312 | 4.5 ms | 106 ms | 217 ms | 0 | 7,452 |
| 6 | Same again | 33,127 | 313 | 4.6 ms | 92 ms | 206 ms | 0 | 7,483 |

## Results: live messages

`k6 run loadtests/ws.js`: every user holds a WebSocket open in one channel, and
1 in 20 sends a message every 5 seconds. Latency runs from "message stored" to
"received by a client". The script's limit is a p95 under 500 ms.

| # | Users | Held for | Messages delivered | p50 | p95 | p99 | Within the limit |
|---|---|---|---|---|---|---|---|
| 7 | 200 | 60 s | 21,608 | 10 ms | 27 ms | 718 ms | Yes |
| 8 | 200 | 45 s | 15,587 | 8 ms | 14 ms | 614 ms | Yes |
| 9 | 200 | 45 s | 15,522 | 8 ms | 18 ms | 651 ms | Yes |
| 10 | 200 | 45 s | 15,634 | 8 ms | 13 ms | 533 ms | Yes |
| 11 | 500 | 60 s | 120,555 | 17 ms | 862 ms | 1,016 ms | No |
| 12 | 500 | 60 s | 119,373 | 16 ms | 894 ms | 1,020 ms | No |

## Findings

> **History cache (runs 3 and 4 against the rest).** With the cache off, the
> history queries reaching Postgres rose from about 7,600 to about 24,200 per
> run, so the cache removes 68% of them. It cannot remove more in this test
> because every new message deletes the cached page, and about 78 messages a
> second go to a single channel. Latency changed much less (p95 of 74-106 ms
> with the cache, 95-115 ms without), because at this load Postgres could keep
> up on its own.

> **One failed send (run 2).** Nginx keeps idle connections to the API open for
> 60 seconds to reuse them, but Node closed them after about 6. Now and then
> Node closed one just as Nginx sent a request on it, and Nginx does not retry a
> failed POST, so the user got a 502. Keeping the API busy while idle connections
> expired made it happen on purpose: 4 of 400 sends failed. Setting
> `server.keepAliveTimeout` to 65 seconds, longer than Nginx waits, took that to
> 0 of 448, and to 0 of 66,219 requests in runs 5 and 6.

> **500 live users (runs 11 and 12).** These missed the 500 ms limit, but only
> while people were signing up. All 500 sign up at once, and hashing 500
> passwords kept both cores busy for 31 seconds. In run 12, messages delivered
> during that time had a p95 of 1,031 ms. Once everyone had joined, the p95 was
> 25 ms and the p99 was 35 ms.

## Next

Run the same scripts against the full Docker Compose stack, with Kafka and the
workers running, and add the results here.
