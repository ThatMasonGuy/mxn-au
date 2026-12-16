import assert from 'node:assert/strict'
import test from 'node:test'
import { expandDraftPhotos, serialiseDraftPhoto, submissionPhotos } from '../functions/everhomes/reportDraftPhotos.mjs'
import { applyFailedPhotoRecoveryState, prepareRestoredPhoto } from '../src/features/everhomes/utils/photoRecovery.js'
import { resolveReportResume } from '../src/features/everhomes/utils/reportResume.js'

const root = 'handovers/5419563c-7792-4c97-a64d-157046621545/'

function photo(index, prefix = 'photos/entrance') {
  const id = '45d56904-06f1-4a49-9a45-' + String(index).padStart(12, '0')
  const token = '8d175515-850d-4ef5-8518-' + String(index).padStart(12, '0')
  const storagePath = root + prefix + '_' + id + '.jpg'
  const url = 'https://firebasestorage.googleapis.com/v0/b/demo-reports.firebasestorage.app/o/'
    + encodeURIComponent(storagePath) + '?alt=media&token=' + token
  return {
    id, storagePath, url, thumbUrl: url, fileSize: 5_000_000, uploadStatus: 'done',
    caption: 'View ' + index + ' — paintwork and skirting beside the doorway checked during the final walkthrough.',
  }
}

test('1,000 captioned originals fit the draft and retained submission limits and resume in order', () => {
  const photos = Array.from({ length: 990 }, (_, i) => photo(i))
  const marketing = Array.from({ length: 10 }, (_, i) => photo(i + photos.length, 'marketing/frontExterior'))
  const draft = {
    version: 2,
    setup: { propertyAddress: 'Synthetic property', pickerValue: 'HPS' },
    checklistSections: [{ id: 'entrance', label: 'Entrance & Doors' }],
    checklistData: { entrance: { photos: photos.map(p => serialiseDraftPhoto(p, root)) } },
    marketingPhotos: { frontExterior: marketing.map(p => serialiseDraftPhoto(p, root)) },
  }
  const json = JSON.stringify(draft)
  assert.ok(Buffer.byteLength(json) < 450 * 1024)
  const result = expandDraftPhotos(JSON.parse(json), root)
  const resume = resolveReportResume({ status: 'failed', draft: result })
  const restored = resume.draft.checklistData.entrance.photos
  const restoredMarketing = resume.draft.marketingPhotos.frontExterior
  assert.equal(restored.length + restoredMarketing.length, 1000)
  for (const [i, image] of [...restored, ...restoredMarketing].entries()) {
    const expected = photos[i] ?? marketing[i - photos.length]
    assert.equal(image.id, expected.id)
    assert.equal(image.url, expected.url)
    assert.equal(image.thumbUrl, expected.url)
    assert.equal(image.caption, expected.caption)
    assert.equal(image.storagePath, expected.storagePath)
    assert.equal(image.fileSize, expected.fileSize)
  }
  const payload = {
    rooms: [{ photos: submissionPhotos(restored) }],
    marketingPhotos: { frontExterior: submissionPhotos(restoredMarketing, { marketing: true }) },
  }
  assert.equal(payload.rooms[0].photos.length, 990)
  assert.equal(payload.marketingPhotos.frontExterior.length, 10)
  assert.equal(payload.rooms[0].photos[989].caption, photos[989].caption)
  assert.equal(payload.rooms[0].photos[989].fileSize, photos[989].fileSize)
  assert.equal(payload.marketingPhotos.frontExterior[9].fileSize, marketing[9].fileSize)
  assert.equal(payload.marketingPhotos.frontExterior[9].storagePath, marketing[9].storagePath)
  assert.ok(Buffer.byteLength(JSON.stringify(payload)) < 700 * 1024)
})

test('old snapshots, nonstandard URLs and incomplete uploads retain their recovery information', () => {
  const first = photo(1)
  const unknown = { ...first, url: 'https://example.invalid/photo.jpg?download=1' }
  const differentPath = { ...photo(2), url: first.url }
  const urlOnly = { ...photo(3), storagePath: '' }
  const unfinished = {
    id: 'local', uploadStatus: 'uploading', caption: 'Door handle',
    intendedStoragePath: root + 'photos/entrance_local.jpg',
  }
  const previous = { version: 1, checklistData: { entrance: { photos: [first] } } }
  assert.deepEqual(expandDraftPhotos(previous, root), previous)
  const draft = {
    version: 2,
    checklistData: { entrance: { photos: [unknown, differentPath, urlOnly, unfinished].map(p => serialiseDraftPhoto(p, root)) } },
  }
  const images = expandDraftPhotos(draft, root).checklistData.entrance.photos.map(prepareRestoredPhoto)
  assert.equal(images[0].url, unknown.url)
  assert.equal(images[1].url, first.url)
  assert.equal(images[1].storagePath, differentPath.storagePath)
  assert.equal(images[2].url, urlOnly.url)
  assert.equal(images[3].id, unfinished.id)
  assert.equal(images[3].intendedStoragePath, unfinished.intendedStoragePath)
  assert.equal(images[3].caption, unfinished.caption)
  assert.equal(images[3].uploadStatus, 'failed')
  assert.equal(applyFailedPhotoRecoveryState(images[3], { localFileAvailable: true }).retryable, true)
  const submitted = submissionPhotos(images)
  assert.equal(submitted.length, 3)
  assert.equal(submitted[2].url, urlOnly.url)
})
