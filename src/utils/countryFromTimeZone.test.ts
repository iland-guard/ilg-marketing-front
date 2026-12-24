// Run with: node --test src/utils/countryFromTimeZone.test.ts
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { countryFromTimeZone } from './countryFromTimeZone.ts'

describe('the billing country suggested by the time zone', () => {
  it('suggests Israel for the Israeli zones', () => {
    assert.equal(countryFromTimeZone('Asia/Jerusalem'), 'IL')
    assert.equal(countryFromTimeZone('Asia/Tel_Aviv'), 'IL')
  })

  it('suggests the US for the American zones, including the nested ones', () => {
    for (const zone of ['America/New_York', 'America/Los_Angeles', 'America/Indiana/Indianapolis', 'America/Kentucky/Louisville', 'Pacific/Honolulu', 'US/Eastern']) {
      assert.equal(countryFromTimeZone(zone), 'US', zone)
    }
  })

  it('suggests nothing for any other zone, so the customer chooses', () => {
    for (const zone of ['Europe/Paris', 'America/Toronto', 'America/Sao_Paulo', 'Asia/Dubai', 'UTC', '']) {
      assert.equal(countryFromTimeZone(zone), undefined, zone)
    }
  })
})
