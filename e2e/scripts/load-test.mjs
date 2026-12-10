import autocannon from 'autocannon';
import fs from 'fs';
import path from 'path';

const BASE_URL = (process.env.LOAD_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD || 'local-demo-only';
const CONNECTIONS = Number(process.env.LOAD_CONNECTIONS || 20);
const DURATION_SECONDS = Number(process.env.LOAD_DURATION_SECONDS || 15);
const REPORT_PATH =
  process.env.LOAD_REPORT_PATH ||
  path.resolve(process.cwd(), '../docs/sprints/sprint-3/evidence/nfr07-load-report.txt');

async function loginAndGetCookie(email) {
  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: DEMO_PASSWORD })
  });
  if (!res.ok) {
    throw new Error(`Login failed for ${email}: HTTP ${res.status}`);
  }
  const setCookie = res.headers.get('set-cookie');
  if (!setCookie) {
    throw new Error(`No session cookie returned for ${email}`);
  }
  return setCookie.split(';')[0];
}

function runAutocannon(opts) {
  return new Promise((resolve, reject) => {
    autocannon(opts, (err, res) => {
      if (err) reject(err);
      else resolve(res);
    });
  });
}

async function main() {
  console.log(`=== NFR-07 Load Test (${BASE_URL}, connections=${CONNECTIONS}, duration=${DURATION_SECONDS}s) ===`);

  const healthRes = await fetch(`${BASE_URL}/api/health`);
  const health = await healthRes.json();
  console.log('Target /api/health:', JSON.stringify(health));

  // Authenticate primary read student + 20 distinct synthetic load students for POST registrations
  const readCookie = await loginAndGetCookie('load_stu_001@load.kmutt.test');
  const eventsRes = await fetch(`${BASE_URL}/api/events`, {
    headers: { Cookie: readCookie }
  });
  if (!eventsRes.ok) {
    throw new Error(`GET /api/events pre-check failed: HTTP ${eventsRes.status}`);
  }
  const { events } = await eventsRes.json();
  const targetEvents = events.filter((e) => e.title.includes('[TARGET-'));
  console.log(`Loaded ${events.length} upcoming events (${targetEvents.length} [TARGET-*] registration endpoints).`);
  if (targetEvents.length < 1) {
    throw new Error('No [LOAD-TEST] [TARGET-*] events found. Run server/scripts/load-seed.ts first.');
  }

  // 1. GET /api/events under 20 concurrent users
  const getResult = await runAutocannon({
    url: `${BASE_URL}/api/events`,
    method: 'GET',
    connections: CONNECTIONS,
    duration: DURATION_SECONDS,
    headers: { Cookie: readCookie }
  });

  // 2. POST /api/events/:id/registrations under 20 concurrent users spread across 20 target events
  const studentCookies = await Promise.all(
    Array.from({ length: CONNECTIONS }, (_, i) =>
      loginAndGetCookie(`load_stu_${String(i + 2).padStart(3, '0')}@load.kmutt.test`)
    )
  );

  let reqIndex = 0;
  const postResult = await runAutocannon({
    url: BASE_URL,
    connections: CONNECTIONS,
    amount: CONNECTIONS * targetEvents.length,
    requests: [
      {
        method: 'POST',
        setupRequest: (req) => {
          const idx = reqIndex++;
          const evt = targetEvents[idx % targetEvents.length];
          const cookie = studentCookies[Math.floor(idx / targetEvents.length) % studentCookies.length];
          return {
            ...req,
            path: `/api/events/${evt.id}/registrations`,
            headers: {
              'Content-Type': 'application/json',
              Cookie: cookie
            },
            body: '{}'
          };
        }
      }
    ]
  });

  const getP95 = getResult.latency.p97_5 ?? getResult.latency.p99;
  const getP90 = getResult.latency.p90;
  const postP95 = postResult.latency.p97_5 ?? postResult.latency.p99;
  const postP90 = postResult.latency.p90;

  const summaryLines = [
    '=== F-17 / NFR-07 Load Test Report (TEST-118) ===',
    `Timestamp (UTC): ${new Date().toISOString()}`,
    `Target URL: ${BASE_URL}`,
    `Target Health: ${JSON.stringify(health)}`,
    `Dataset: ${events.length} upcoming events (${targetEvents.length} [TARGET-*] events), 5,000+ registrations`,
    `Concurrency: ${CONNECTIONS} concurrent users`,
    '',
    '--- 1. GET /api/events ---',
    `Requests Total: ${getResult.requests.total} (${getResult.requests.average} req/s)`,
    `2xx: ${getResult['2xx']} | 4xx: ${getResult['4xx']} | 5xx: ${getResult['5xx']} | Errors: ${getResult.errors}`,
    `Latency (ms): p50=${getResult.latency.p50} | p90=${getP90} | p97.5=${getP95} | p99=${getResult.latency.p99} | max=${getResult.latency.max}`,
    `NFR-07 Threshold (p95 < 500 ms & 5xx == 0): ${getP95 < 500 && getResult['5xx'] === 0 ? 'PASS' : 'FAIL'}`,
    '',
    '--- 2. POST /api/events/:id/registrations ---',
    `Requests Total: ${postResult.requests.total} (${postResult.requests.average} req/s)`,
    `2xx: ${postResult['2xx']} | 4xx: ${postResult['4xx']} | 5xx: ${postResult['5xx']} | Errors: ${postResult.errors}`,
    `Latency (ms): p50=${postResult.latency.p50} | p90=${postP90} | p97.5=${postP95} | p99=${postResult.latency.p99} | max=${postResult.latency.max}`,
    `NFR-07 Threshold (p95 < 500 ms & 5xx == 0): ${postP95 < 500 && postResult['5xx'] === 0 ? 'PASS' : 'FAIL'}`
  ];

  const report = summaryLines.join('\n') + '\n';
  console.log('\n' + report);

  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  fs.writeFileSync(REPORT_PATH, report, 'utf8');
  console.log(`Saved raw NFR-07 report to ${REPORT_PATH}`);

  if (getP95 >= 500 || postP95 >= 500 || getResult['5xx'] > 0 || postResult['5xx'] > 0) {
    console.error('❌ NFR-07 performance or error threshold failed.');
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('❌ load-test failed:', err);
  process.exit(1);
});
