import type { ActivationResponse, LicenseData } from './types'

export function mapToResponse(license: LicenseData): ActivationResponse {
  const expiresAt = license.status === 'trial' ? license.trial_ends_at : license.expires_at

  return {
    instanceId: license.instanceId,
    licenseKey: license.licenseKey,
    user_name: license.user_name,
    user_email: license.user_email,
    ai_mode: license.ai_mode,
    status: license.status,
    expires_at: expiresAt,
    ai_details: license.ai_details
      ? {
          token: license.ai_details.token,
          limit: license.ai_details.limit,
          limit_remaining: license.ai_details.limit_remaining,
          expires_at: license.ai_details.expires_at,
        }
      : undefined,
  }
}
