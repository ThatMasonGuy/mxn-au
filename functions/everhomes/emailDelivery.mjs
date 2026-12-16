export function normaliseEmailDeliveries(results, targets) {
  return results.map((result, index) => {
    const target = targets[index]
    const error = result.status === 'rejected'
      ? result.reason
      : result.value?.error
    const providerId = error ? null : result.value?.data?.id ?? null
    // The provider can accept a message even if its response never arrives.
    const unknown = result.status === 'rejected' || error?.statusCode === null
      || error?.statusCode >= 500 || (!error && !providerId)

    return {
      ...target,
      sent: Boolean(providerId),
      providerId,
      providerStatus: unknown ? 'unknown' : error ? 'failed' : 'sent',
      error: error?.message ?? (error ? String(error) : null),
    }
  })
}
