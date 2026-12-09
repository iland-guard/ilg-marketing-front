import { BACKEND_URL } from '../constants/backend'

/** Marketing leads land on the production backend unless overridden (not localhost). */
export const ILG_API_BASE_URL =
  (import.meta.env.VITE_ILG_API_BASE_URL as string | undefined)?.replace(
    /\/$/,
    '',
  ) || BACKEND_URL

export type MarketingLeadPayload = {
  name: string
  email: string
  phone: string
  message?: string
  language?: string
  /** Staff-facing subject; defaults to a regular marketing lead. */
  subject?: string
}

export async function submitMarketingLead(
  payload: MarketingLeadPayload,
): Promise<{ ok: true; inquiryId?: string }> {
  const phone = payload.phone.trim()
  const guestName = payload.name.trim()
  const guestEmail = payload.email.trim()
  const note = payload.message?.trim()
  const language = payload.language?.trim().slice(0, 2).toLowerCase()

  const res = await fetch(`${ILG_API_BASE_URL}/wa-support-desk/leads`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      phone,
      guestName,
      guestEmail,
      source: 'marketing',
      subject: payload.subject ?? 'ליד מאתר השיווק',
      message: note || undefined,
      language: language || undefined,
      notifyStaff: true,
    }),
  })

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(text || `Lead submit failed (${res.status})`)
  }

  const data = (await res.json()) as {
    ok?: boolean
    lead?: { inquiryId?: string }
  }
  return { ok: true, inquiryId: data.lead?.inquiryId }
}
