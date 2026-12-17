// Use whole calendar days so time zones and daylight saving cannot shift a bill.
function day(value) {
    if (!/^\d{4}-\d\d-\d\d$/.test(value)) return NaN
    const date = new Date(value + 'T00:00:00Z')
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return NaN
    return date.getTime() / 86400000
}

export function waterBill({ amount, start, end, count, periods }) {
    if (!start || !end || amount === '') return { hint: 'Enter the bill cost and both bill dates to see the split.' }
    const first = day(start)
    const last = day(end)
    const days = last - first + 1
    if (!(days > 0)) return { error: 'The bill end date must be on or after the start date.' }
    const cents = Math.round(Number(amount) * 100)
    if (!/^\d*\.?\d{0,2}$/.test(amount) || !Number.isSafeInteger(cents) || cents <= 0) {
        return { error: 'Enter a positive bill cost with up to two decimal places.' }
    }
    if (!periods.length) return { error: 'Add a participant to calculate the split.' }
    const ranges = periods.map(p => [day(p.start), p.stillActive ? last : day(p.end)])
    const invalid = ranges.findIndex(([a, b]) => !(first <= a && a <= b && b <= last))
    if (invalid !== -1) {
        const label = count == null ? 'Participant ' + (invalid + 1) : 'Participation'
        return { error: label + ' dates must be within the bill period, with the start on or before the end.' }
    }

    if (count != null) {
        const n = Number(count)
        if (!Number.isSafeInteger(n) || n < 1) return { error: 'Enter a whole number of participants, at least one.' }
        const occupiedDays = ranges[0][1] - ranges[0][0] + 1
        const allocated = Math.round(cents * occupiedDays / days)
        return { cents, days, occupiedDays, each: Math.floor(allocated / n), extra: allocated % n, vacant: cents - allocated }
    }

    // Split each interval of constant occupancy. Runtime depends on move dates,
    // not the number of calendar days entered.
    const boundaries = [...new Set([first, last + 1, ...ranges.flatMap(([a, b]) => [a, b + 1])])].sort((a, b) => a - b)
    const shares = ranges.map(() => 0)
    let vacantDays = 0
    for (let i = 1; i < boundaries.length; i++) {
        const from = boundaries[i - 1]
        const length = boundaries[i] - from
        const active = ranges.flatMap(([a, b], index) => a <= from && from <= b ? [index] : [])
        if (!active.length) vacantDays += length
        for (const index of active) shares[index] += length / active.length
    }
    // Assign leftover cents to the largest fractional remainders, in row order on ties.
    // Round the occupied portion once, as in Easy Mode. Adding a person
    // must not change the cost of the days the property was vacant.
    const allocated = Math.round(cents * (days - vacantDays) / days)
    const raw = shares.map(weight => cents * weight / days)
    const costs = raw.map(Math.floor)
    const remaining = allocated - costs.reduce((sum, value) => sum + value, 0)
    const order = raw.map((_, i) => i).sort((a, b) => (raw[b] - costs[b]) - (raw[a] - costs[a]))
    for (const i of order.slice(0, remaining)) costs[i]++
    return { cents, days, costs, vacant: cents - allocated }
}
