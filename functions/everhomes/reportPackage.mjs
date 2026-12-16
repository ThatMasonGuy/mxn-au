import { crc32 } from 'node:zlib'
import { safeArchiveKey } from './reportArtifacts.mjs'
import { safeReportFilename } from './reportZip.mjs'
import { runConcurrent } from './reportAssetDownloads.mjs'

// Each checkpoint is a sequence of complete ZIP STORE entries. Their sizes
// and CRCs are known up front. The final worker writes the PDF and index,
// then Cloud Storage composes the ordered objects without rereading the photos.
// ZIP APPNOTE sections 4.3.7, 4.3.12–16 and 4.5.3. Individual files are
// bounded by upload limits. Offsets and the whole package can exceed 4 GiB.
const ZIP32_MAX = 0xffffffff
const UTF8 = 0x800
function entry(name, buffer, day) {
  const filename = Buffer.from(name)
  if (buffer.length >= ZIP32_MAX) throw new Error('An individual report file is too large.')
  const header = Buffer.alloc(30)
  header.writeUInt32LE(0x04034b50)
  header.writeUInt16LE(20, 4)
  header.writeUInt16LE(UTF8, 6)
  header.writeUInt16LE(day, 12)
  header.writeUInt32LE(crc32(buffer), 14)
  header.writeUInt32LE(buffer.length, 18)
  header.writeUInt32LE(buffer.length, 22)
  header.writeUInt16LE(filename.length, 26)
  return { header: Buffer.concat([header, filename]), buffer }
}

function centralEntry(header, offset) {
  const large = offset >= ZIP32_MAX
  const record = Buffer.alloc(46)
  record.writeUInt32LE(0x02014b50)
  record.writeUInt16LE(45, 4)
  header.copy(record, 6, 4, 30)
  if (large) {
    record.writeUInt16LE(45, 6)
    record.writeUInt16LE(12, 30)
  }
  record.writeUInt32LE(large ? ZIP32_MAX : offset, 42)
  const extra = Buffer.alloc(large ? 12 : 0)
  if (large) {
    extra.writeUInt16LE(1)
    extra.writeUInt16LE(8, 2)
    extra.writeBigUInt64LE(BigInt(offset), 4)
  }
  return Buffer.concat([record, header.subarray(30), extra])
}

function directory(headers) {
  let offset = 0
  const records = headers.map(header => {
    const record = centralEntry(header, offset)
    offset += header.length + header.readUInt32LE(18)
    return record
  })
  const size = records.reduce((sum, record) => sum + record.length, 0)
  const count = records.length
  if (offset >= ZIP32_MAX || count >= 0xffff || size >= ZIP32_MAX) {
    const zip64 = Buffer.alloc(56)
    zip64.writeUInt32LE(0x06064b50)
    zip64.writeBigUInt64LE(44n, 4)
    zip64.writeUInt16LE(45, 12)
    zip64.writeUInt16LE(45, 14)
    zip64.writeBigUInt64LE(BigInt(count), 24)
    zip64.writeBigUInt64LE(BigInt(count), 32)
    zip64.writeBigUInt64LE(BigInt(size), 40)
    zip64.writeBigUInt64LE(BigInt(offset), 48)
    const locator = Buffer.alloc(20)
    locator.writeUInt32LE(0x07064b50)
    locator.writeBigUInt64LE(BigInt(offset + size), 8)
    locator.writeUInt32LE(1, 16)
    records.push(zip64, locator)
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(Math.min(count, 0xffff), 8)
  end.writeUInt16LE(Math.min(count, 0xffff), 10)
  end.writeUInt32LE(Math.min(size, ZIP32_MAX), 12)
  end.writeUInt32LE(Math.min(offset, ZIP32_MAX), 16)
  return { offset, bytes: Buffer.concat([...records, end]) }
}

function dosDate(date) {
  const [year, month, day] = date.split('-').map(Number)
  return ((Math.max(1980, Math.min(2107, year)) - 1980) << 9) | (month << 5) | day
}

function extension(asset) {
  const ext = asset.storagePath?.split('.').pop()?.toLowerCase()
  return ['jpg', 'png', 'webp', 'heic', 'heif', 'avif'].includes(ext) ? ext : 'jpg'
}

export async function savePhotoBatch({ bucket, root, batch, loadAsset, date }) {
  const { default: sharp } = await import('sharp')
  const entries = await runConcurrent(batch.map(({ asset, index, roomId, slotKey }) => async () => {
    const raw = await loadAsset(asset)
    const marketing = slotKey !== undefined
    const key = marketing ? safeArchiveKey(slotKey, 'marketing') : safeArchiveKey(roomId, 'room')
    const filename = key + '_' + (index + 1) + '.' + extension(asset)
    const name = date + '/Photos/' + (marketing ? 'marketing/' : '') + filename
    const original = entry(name, raw, dosDate(date))
    const preview = marketing ? null : await sharp(raw).rotate()
      .resize(500, null, { withoutEnlargement: true })
      .jpeg({ quality: 60 }).toBuffer({ resolveWithObject: true })
    return { ...original, filename, preview }
  }), 6)
  const metadata = Buffer.from(JSON.stringify(entries.map(({ header, filename, preview }) => ({
    header: header.toString('base64'), filename,
    width: preview?.info.width, height: preview?.info.height,
    length: preview?.data.length ?? 0,
  }))))
  const length = Buffer.alloc(4)
  length.writeUInt32LE(metadata.length)
  const previews = entries.flatMap(item => item.preview ? [item.preview.data] : [])
  // Write both before advancing the cursor. An interrupted task can only
  // leave unreferenced objects under its own unique task ID.
  await bucket.file(root + '.part').save(Buffer.concat(entries.flatMap(e => [e.header, e.buffer])))
  await bucket.file(root + '.preview').save(Buffer.concat([length, metadata, ...previews]))
}

export async function loadPhotoBatches(bucket, roots, assets) {
  const batches = await runConcurrent(roots.map(root => async () => {
    const [data] = await bucket.file(root + '.preview').download()
    let position = 4 + data.readUInt32LE()
    const metadata = JSON.parse(data.toString('utf8', 4, position))
    const entries = metadata.map(item => {
      const start = position
      position += item.length
      return { ...item, buffer: data.subarray(start, position) }
    })
    if (position !== data.length) throw new Error('Incomplete report preview.')
    return entries
  }))
  const entries = batches.flat()
  if (entries.length !== assets.length) throw new Error('Incomplete report photo set.')
  return {
    headers: entries.map(item => Buffer.from(item.header, 'base64')),
    photoAssets: entries.flatMap(({ buffer, width, height, filename }, i) => {
      const { asset, roomId, roomLabel, slotKey } = assets[i]
      if (slotKey !== undefined) return []
      return [{ buffer, width, height, filename, roomId, roomLabel,
        caption: asset.caption ?? '', storagePath: asset.storagePath ?? null }]
    }),
  }
}

export async function publishPackage({ bucket, roots, headers, date, pdfName, pdfBuffer, zipName, path, root }) {
  const pdf = entry(date + '/' + safeReportFilename(pdfName), pdfBuffer, dosDate(date))
  const index = directory([...headers, pdf.header])
  const tail = root + '.tail'
  await bucket.file(tail).save(Buffer.concat([pdf.header, pdf.buffer, index.bytes]))
  let sources = [...roots.map(part => part + '.part'), tail]
  // GCS allows 1 to 32 source objects per compose request.
  let level = 0
  while (sources.length > 32) {
    const groups = []
    for (let i = 0; i < sources.length; i += 32) groups.push(sources.slice(i, i + 32))
    sources = await runConcurrent(groups.map((group, i) => async () => {
      if (group.length === 1) return group[0]
      const output = root + '.' + level + '.' + i + '.part'
      await bucket.combine(group, output)
      return output
    }), 3)
    level++
  }
  await bucket.combine(sources, path)
  await bucket.file(path).setMetadata({
    contentType: 'application/zip',
    contentDisposition: 'attachment; filename="' + zipName + '"',
  })
  return index.offset + index.bytes.length
}
