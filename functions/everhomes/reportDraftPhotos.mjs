// Both the browser and the draft endpoint use this format. A complete photo
// needs one object name and a download token, even though the UI uses the same
// URL for the thumbnail and the original. Preserve unfamiliar URLs verbatim.
const firebaseMedia = /^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/([\w.-]+)\/o\/([^?]+)\?alt=media&token=([\w-]+)$/

export function serialiseDraftPhoto(photo, storageRoot) {
  const { id, storagePath, url, caption, fileSize } = photo
  const saved = { id: id ?? null, caption: caption ?? '', fileSize: fileSize ?? 0 }
  if (photo.uploadStatus !== 'done' || !url || !storagePath) {
    return {
      ...saved,
      url: url ?? null,
      thumbUrl: url ?? photo.thumbUrl ?? null,
      storagePath: storagePath ?? '',
      intendedStoragePath: photo.intendedStoragePath ?? storagePath ?? '',
      errorCode: photo.errorCode ?? null,
      errorMessage: photo.errorMessage ?? '',
      retryable: photo.retryable !== false,
      retryNote: photo.retryNote ?? '',
      attempts: photo.attempts ?? 0,
      localBackupAvailable: photo.localBackupAvailable !== false,
      uploadStatus: photo.uploadStatus === 'done' ? 'done' : 'failed',
    }
  }

  const match = firebaseMedia.exec(url)
  if (storageRoot && storagePath.startsWith(storageRoot) && match && match[2] === encodeURIComponent(storagePath)) {
    return { ...saved, object: storagePath.slice(storageRoot.length), bucket: match[1], token: match[3] }
  }
  return { ...saved, storagePath, url, uploadStatus: 'done' }
}

// Expand on the server so a resume link also works in an older open tab.
export function expandDraftPhotos(draft, storageRoot) {
  if (draft?.version !== 2) return draft
  function expand(photo) {
    if (photo.object && photo.bucket && photo.token) {
      const { object, bucket, token, ...saved } = photo
      const storagePath = storageRoot + object
      const url = `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(storagePath)}?alt=media&token=${token}`
      return { ...saved, storagePath, url, thumbUrl: url, uploadStatus: 'done' }
    }
    return photo.uploadStatus === 'done' ? { ...photo, thumbUrl: photo.thumbUrl ?? photo.url } : photo
  }
  return {
    ...draft,
    version: 1,
    checklistData: Object.fromEntries(Object.entries(draft.checklistData ?? {}).map(([id, section]) => [
      id, { ...section, photos: (section.photos ?? []).map(expand) },
    ])),
    marketingPhotos: Object.fromEntries(Object.entries(draft.marketingPhotos ?? {}).map(([slot, photos]) => [
      slot, photos.map(expand),
    ])),
  }
}

// The generator opens owned objects directly through the Admin SDK.
export function submissionPhotos(photos = [], { marketing = false } = {}) {
  return photos
    .filter(photo => photo.uploadStatus === 'done' && (photo.storagePath || photo.url))
    .map(photo => ({
      ...(photo.storagePath ? { storagePath: photo.storagePath } : { url: photo.url }),
      ...(!marketing ? { caption: photo.caption ?? '' } : {}),
      fileSize: photo.fileSize ?? 0,
    }))
}
