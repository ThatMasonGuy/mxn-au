import test from 'node:test'
import assert from 'node:assert/strict'
import { authErrorMessage, newPasswordError, resetContinueUrl, returnPath } from '../src/shared/utils/authPolicy.js'

test('new passwords allow passphrases, common separators, Unicode and spaces at either end', () => {
  for (const value of ['a-b-c-d-e', 'a_b_c_d_e', 'a+b+c+d+e', 'two words', ' long enough ', '🌙星空と月明かり', '[]{}|~=$']) {
    assert.equal(newPasswordError(value), '')
  }
  assert.ok(newPasswordError('1234567'))
  assert.ok(newPasswordError('🌙🌙🌙🌙'))
})

test('a redirect can return to an internal page with state but cannot loop or leave MXN', () => {
  assert.equal(returnPath('/daily?game=connections#today'), '/daily?game=connections#today')
  for (const target of [undefined, ['/admin'], 'https://example.org', '//example.org', '/\\example.org', '/a/..//elsewhere', '/login/', '/LOGIN/signup', '/ext/forgot-password?from=nav']) {
    assert.equal(returnPath(target), '/')
  }
})

test('the reset email uses an authorised return host and carries only the extension context', () => {
  assert.equal(resetContinueUrl('https://mxn.au'), 'https://mxn-au.web.app/login?returnToMxn=1')
  assert.equal(resetContinueUrl('https://mxn.au', true), 'https://mxn-au.web.app/ext/login?returnToMxn=1&source=extension')
  assert.equal(resetContinueUrl('https://mxn-au.web.app'), 'https://mxn-au.web.app/login')
})

test('sign-in protects email privacy and distinguishes service issues from credential failures', () => {
  const rejected = authErrorMessage('auth/invalid-credential')
  assert.equal(authErrorMessage('auth/user-not-found'), rejected)
  assert.equal(authErrorMessage('auth/wrong-password'), rejected)
  assert.notEqual(authErrorMessage('auth/too-many-requests'), rejected)
  assert.notEqual(authErrorMessage('auth/network-request-failed'), rejected)
  assert.notEqual(authErrorMessage('auth/email-already-in-use'), rejected)
})
