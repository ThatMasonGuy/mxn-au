import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { generateInspectionReport } from '../functions/everhomes/generateInspectionReport.mjs'

test('the hosted app can preflight a cross-origin JSON submission before uploading a report', async () => {
  const origin = 'https://mxn.au'
  const request = {
    method: 'OPTIONS',
    headers: {
      origin,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'content-type',
    },
  }
  const headers = new Map()
  const response = Object.assign(new EventEmitter(), {
    setHeader(name, value) { headers.set(name.toLowerCase(), value) },
    getHeader(name) { return headers.get(name.toLowerCase()) },
    set(name, value) { this.setHeader(name, value) },
    status(code) { this.statusCode = code; return this },
    end() { this.emit('finish') },
    send() { this.end() },
  })
  await generateInspectionReport(request, response)
  assert.equal(response.statusCode, 204)
  assert.ok([origin, '*'].includes(response.getHeader('access-control-allow-origin')))
  assert.ok(response.getHeader('access-control-allow-methods').split(/,\s*/).includes('POST'))
  assert.ok(response.getHeader('access-control-allow-headers').toLowerCase().split(/,\s*/).includes('content-type'))
})
