import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { Readable, Writable } from 'node:stream'
import test from 'node:test'

import { selectDirectRegenerationAssets } from '../functions/everhomes/regenerationAssets.mjs'
import { writeReportZip } from '../functions/everhomes/reportZip.mjs'
import { loadPhotoBatches, publishPackage, savePhotoBatch } from '../functions/everhomes/reportPackage.mjs'
import {
  MAX_REPORT_PHOTO_BYTES,
  evaluateReportPhotoSize,
} from '../src/features/everhomes/utils/reportPhotoPolicy.js'

test('the assembled archive preserves the order and bytes of more than 32 saved parts', async () => {
  const require = createRequire(new URL('../functions/package.json', import.meta.url))
  const objects = new Map()
  const bucket = {
    file: name => ({
      save: async buffer => objects.set(name, buffer),
      download: async () => [objects.get(name)],
      setMetadata: async () => {},
    }),
    async combine(paths, destination) {
      assert.ok(paths.length >= 1 && paths.length <= 32)
      objects.set(destination, Buffer.concat(paths.map(path => objects.get(path))))
    },
  }
  const date = '2026-12-16'
  const assets = Array.from({ length: 35 }, (_, index) => ({
    asset: { storagePath: 'marketing/' + index + '.jpg' }, index, slotKey: 'hero',
  }))
  const roots = assets.map((_, i) => 'work/' + i)
  const loadAsset = async asset => Buffer.from(asset.storagePath)
  for (const [i, asset] of assets.entries()) {
    await savePhotoBatch({ bucket, root: roots[i], batch: [asset], loadAsset, date })
  }
  const { headers, photoAssets } = await loadPhotoBatches(bucket, roots, assets)
  assert.deepEqual(photoAssets, [])
  const pdfBuffer = Buffer.from('synthetic report')
  const size = await publishPackage({
    bucket, roots, headers, date, pdfName: '../report.pdf', pdfBuffer,
    zipName: 'report.zip', path: 'final.zip', root: 'work/last',
  })
  const packageBytes = objects.get('final.zip')
  assert.equal(size, packageBytes.length)
  const archive = await require('unzipper').Open.buffer(packageBytes)
  const pdf = archive.files.pop()
  assert.equal(pdf.path, date + '/report.pdf')
  assert.deepEqual(await pdf.buffer(), pdfBuffer)
  assert.equal(archive.files.length, assets.length)
  for (const [i, file] of archive.files.entries()) {
    assert.ok(file.path.startsWith(date + '/Photos/marketing/'))
    assert.deepEqual(await file.buffer(), await loadAsset(assets[i].asset))
  }
})

test('report uploads allow aggregate photo sets larger than 300 MB', () => {
  const threeMegabytes = 3 * 1024 * 1024
  const existingPhotos = Array.from({ length: 149 }, () => threeMegabytes)

  const result = evaluateReportPhotoSize(threeMegabytes, existingPhotos)

  assert.equal(result.allowed, true)
  assert.equal(result.aggregateBytes, 450 * 1024 * 1024)
  assert.equal(evaluateReportPhotoSize(MAX_REPORT_PHOTO_BYTES).allowed, false)
})

test('regeneration uses the retained archive instead of checking deleted photos individually', () => {
  const photos = Array.from({ length: 150 }, (_, index) => ({
    label: `photo ${index + 1}`,
    storagePathKey: 'storagePath',
  }))
  const signature = { label: 'staff signature', storagePathKey: 'signatureStoragePath' }
  const allAssets = [...photos, signature]

  assert.deepEqual(selectDirectRegenerationAssets(allAssets, true), [signature])
  assert.deepEqual(selectDirectRegenerationAssets(allAssets, false), allAssets)
})

test('streamed report package includes the PDF and 150 originals in the SharePoint-ready layout', async () => {
  let activeSourceStreams = 0
  let maxActiveSourceStreams = 0
  const zipAssets = Array.from({ length: 150 }, (_, index) => ({
    filename: `room_${index + 1}.jpg`,
    contents: Buffer.from(`photo-${index + 1}`),
  }))
  const marketingAssets = [{
    filename: 'hero_1.jpg',
    contents: Buffer.from('marketing-photo'),
  }]
  const chunks = []
  const destination = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(Buffer.from(chunk))
      callback()
    },
  })

  const result = await writeReportZip({
    zipAssets,
    marketingAssets,
    inspectionDate: '2026-08-25',
    reportFile: Promise.resolve({
      filename: 'Inspection_Report_1_Example_Street.pdf',
      buffer: Buffer.from('report-pdf'),
    }),
    openAssetStream: async (asset) => {
      activeSourceStreams += 1
      maxActiveSourceStreams = Math.max(maxActiveSourceStreams, activeSourceStreams)
      let started = false
      const source = new Readable({
        read() {
          if (started) return
          started = true
          setImmediate(() => {
            this.push(asset.contents)
            this.push(null)
          })
        },
      })
      source.once('end', () => {
        activeSourceStreams -= 1
      })
      return source
    },
    destination,
  })
  const archive = Buffer.concat(chunks)
  const expectedSourceBytes = [...zipAssets, ...marketingAssets]
    .reduce((sum, asset) => sum + asset.contents.length, 0)

  assert.equal(result.sourceBytes, expectedSourceBytes)
  assert.equal(result.zipBytes, archive.length)
  assert.equal(maxActiveSourceStreams, 1)
  assert.equal(archive.subarray(0, 2).toString('ascii'), 'PK')
  assert.match(archive.toString('latin1'), /2026-08-25\/Inspection_Report_1_Example_Street\.pdf/)
  assert.match(archive.toString('latin1'), /2026-08-25\/Photos\/room_150\.jpg/)
  assert.match(archive.toString('latin1'), /2026-08-25\/Photos\/marketing\/hero_1\.jpg/)
  assert.match(archive.toString('latin1'), /report-pdf/)
})

test('streamed report package aborts its active source when sibling artifact work fails', async () => {
  const controller = new AbortController()
  let openedStreams = 0
  let activeSourceClosed = false
  const destination = new Writable({
    write(_chunk, _encoding, callback) {
      callback()
    },
  })

  const archiveWork = writeReportZip({
    zipAssets: [
      { filename: 'room_1.jpg' },
      { filename: 'room_2.jpg' },
    ],
    propertyAddress: '1 Example Street',
    inspectionDate: '2026-08-25',
    reportFile: Promise.resolve({ filename: 'Report.pdf', buffer: Buffer.from('report-pdf') }),
    openAssetStream: async () => {
      openedStreams += 1
      const source = new Readable({ read() {} })
      source.once('close', () => {
        activeSourceClosed = true
      })
      return source
    },
    destination,
    signal: controller.signal,
  })

  setImmediate(() => controller.abort(new Error('PDF generation failed')))

  await assert.rejects(archiveWork, /PDF generation failed/)
  assert.equal(openedStreams, 1)
  assert.equal(activeSourceClosed, true)
})

test('report package paths cannot escape the date folder', async () => {
  const chunks = []
  const destination = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(Buffer.from(chunk))
      callback()
    },
  })

  await writeReportZip({
    zipAssets: [],
    inspectionDate: '../../outside',
    reportFile: Promise.resolve({
      filename: '../../Unsafe:Report.pdf',
      buffer: Buffer.from('report-pdf'),
    }),
    openAssetStream: async () => {
      throw new Error('No photo stream should be opened')
    },
    destination,
  })

  const archiveText = Buffer.concat(chunks).toString('latin1')
  assert.match(archiveText, /Undated\/Unsafe_Report\.pdf/)
  assert.doesNotMatch(archiveText, /\.\.\//)
})
