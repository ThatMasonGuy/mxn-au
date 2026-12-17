import { execSync } from 'node:child_process'

const env = { ...process.env }
delete env.FIREBASE_TOKEN
delete env.GOOGLE_APPLICATION_CREDENTIALS

// Long Windows temp paths can prevent the Firestore emulator opening its socket.
if (process.platform === 'win32' && !env.JAVA_TOOL_OPTIONS?.includes('jdk.net.unixdomain.tmpdir=')) {
  env.JAVA_TOOL_OPTIONS = [env.JAVA_TOOL_OPTIONS, `-Djdk.net.unixdomain.tmpdir=${env.SystemRoot}\\Temp`].filter(Boolean).join(' ')
}

execSync('firebase emulators:exec --project demo-mxn-auth --config firebase.auth-test.json --only auth,firestore "node --test --test-concurrency=1 tests/emulator/auth.test.mjs tests/emulator/core.test.mjs"', {
  env, stdio: 'inherit'
})
