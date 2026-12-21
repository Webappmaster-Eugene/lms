// Проверка реальных очередей образа LMS. Приёмники появляются только через 90 с.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { setTimeout as wait } from 'node:timers/promises'

const image = 'lms-observability-local:0.145.0'
const network = 'lms-otel-outage-' + process.pid
const containers = []
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim()
const port = (id, value) => 'http://' + docker('port', id, String(value) + '/tcp')
const run = (...args) => {
  const id = docker('run', '-d', '--network', network, '--read-only', '--memory', '192m', ...args)
  containers.push(id)
  return id
}

async function eventually(check, message) {
  const deadline = Date.now() + 120_000
  while (Date.now() < deadline) {
    if (await check()) return
    await wait(1000)
  }
  assert.fail(message)
}

const resource = { attributes: [{ key: 'service.name', value: { stringValue: 'lms-platform' } }] }
const count = 9
const nanos = () => String(BigInt(Date.now()) * 1_000_000n)
const startTimeUnixNano = nanos()
async function send(url, n) {
  const timeUnixNano = nanos()
  const metric = { name: 'lms_recovery_probe', gauge: { dataPoints: [{ timeUnixNano, asInt: String(n) }] } }
  const span = { name: 'probe-span-' + n, traceId: 'a'.repeat(32), spanId: String(n).padStart(16, '0'), startTimeUnixNano, endTimeUnixNano: timeUnixNano }
  const log = { timeUnixNano, body: { stringValue: 'probe-log-' + n } }
  for (const [signal, body] of Object.entries({
    metrics: { resourceMetrics: [{ resource, scopeMetrics: [{ metrics: [metric] }] }] },
    logs: { resourceLogs: [{ resource, scopeLogs: [{ logRecords: [log] }] }] },
    traces: { resourceSpans: [{ resource, scopeSpans: [{ spans: [span] }] }] },
  })) {
    const response = await fetch(url + '/v1/' + signal, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
    })
    assert.equal(response.status, 200, signal)
  }
}

function logs(id) {
  const result = spawnSync('docker', ['logs', id], { encoding: 'utf8' })
  assert.equal(result.status, 0)
  return result.stdout + result.stderr
}

docker('network', 'create', network)
try {
  const collector = run('--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '-e', 'GOMEMLIMIT=144MiB',
    '-e', 'LMS_PROMETHEUS_REMOTE_WRITE_ENDPOINT=http://metrics-sink:9090/api/v1/write',
    '-e', 'LMS_LOKI_OTLP_ENDPOINT=http://otlp-sink:4318',
    '-e', 'LMS_TEMPO_OTLP_GRPC_ENDPOINT=otlp-sink:4317',
    '-p', '127.0.0.1::4318', '-p', '127.0.0.1::13133', image)
  const health = port(collector, 13133)
  const otlp = port(collector, 4318)
  await eventually(async () => fetch(health, { signal: AbortSignal.timeout(2000) }).then(r => r.ok, () => false), 'Collector not ready')
  const start = Date.now()
  for (let i = 1; i <= count; i++) {
    await send(otlp, i)
    await wait(10_000)
  }
  const outage = Date.now() - start
  assert.doesNotMatch(logs(collector), /Dropping data|sending queue is full/i)

  const sinkConfig = JSON.stringify({
    receivers: { otlp: { protocols: { grpc: { endpoint: '0.0.0.0:4317' }, http: { endpoint: '0.0.0.0:4318' } } } },
    exporters: { debug: { verbosity: 'detailed' } },
    service: { pipelines: {
      logs: { receivers: ['otlp'], exporters: ['debug'] },
      traces: { receivers: ['otlp'], exporters: ['debug'] },
    } },
  })
  const sink = run('--network-alias', 'otlp-sink', '-e', 'SINK_CONFIG=' + sinkConfig, image, '--config=env:SINK_CONFIG')
  const prom = run('--network-alias', 'metrics-sink', '--tmpfs', '/prometheus:size=64m,uid=65534,gid=65534',
    '-p', '127.0.0.1::9090', 'prom/prometheus:v3.9.1', '--config.file=/etc/prometheus/prometheus.yml',
    '--web.enable-remote-write-receiver', '--storage.tsdb.retention.time=1h')
  const query = port(prom, 9090) + '/api/v1/query?query=' + encodeURIComponent('lms_recovery_probe{service_name="lms-platform"}[10m]')
  const expected = Array.from({ length: count }, (_, i) => String(i + 1))
  await eventually(async () => {
    const response = await fetch(query, { signal: AbortSignal.timeout(3000) }).catch(() => null)
    if (!response?.ok) return false
    const rows = (await response.json()).data.result
    if (!rows.length || rows[0].values.length < count) return false
    assert.equal(rows.length, 1)
    assert.deepEqual(rows[0].values.map(([, value]) => value), expected)
    const received = logs(sink)
    return expected.every(n => received.includes('probe-log-' + n) && received.includes('probe-span-' + n))
  }, 'Missing telemetry after recovery')
  assert.doesNotMatch(logs(collector), /Dropping data|sending queue is full/i)
  console.error(JSON.stringify({ outage, recoveredAfterMs: Date.now() - start - outage, metrics: count, logs: count, spans: count }))
} finally {
  for (const id of containers.reverse()) docker('rm', '-fv', id)
  docker('network', 'rm', network)
}
