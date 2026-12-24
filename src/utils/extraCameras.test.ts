// Run with: node --test src/utils/extraCameras.test.ts
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { dueRenewalTerms, termsWithExtra } from './extraCameras.ts'

const monthly = { id: 'p1', name: 'Pro', maxCameras: 4, priceCents: 1000, currency: 'USD', billingCycle: 'MONTHLY' as const, extraCameraPriceCents: 200 }
const yearly = { ...monthly, name: 'Pro yearly', priceCents: 10000, billingCycle: 'YEARLY' as const }

describe('what a lapsed subscription is paid with', () => {
  it('shows the package and extra cameras its renewal is due at, as the server reports them', () => {
    const due = dueRenewalTerms(monthly, { package: { id: 'p1' }, nextRenewal: { package: yearly, extraCameras: 3 } })

    assert.equal(due.shown.billingCycle, 'YEARLY')
    assert.equal(due.shown.id, 'p1')
    assert.equal(due.extraCameras, 3)
    assert.equal(termsWithExtra(due.shown, 3).priceCents, 10600)
  })

  it('shows a package that is not the lapsed one as it is', () => {
    const due = dueRenewalTerms(monthly, { package: { id: 'other' }, nextRenewal: { package: yearly, extraCameras: 3 } })

    assert.equal(due.shown, monthly)
    assert.equal(due.extraCameras, null)
  })

  it('keeps the chosen package against a server that sends no renewal terms', () => {
    assert.equal(dueRenewalTerms(monthly, { package: { id: 'p1' } }).shown, monthly)
    assert.equal(dueRenewalTerms(monthly, null).shown, monthly)
  })
})
