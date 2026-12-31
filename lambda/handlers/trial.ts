import * as crypto from 'node:crypto'
import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda'
import { config } from '../shared/config'
import { getLicenseByInstanceId, getLicensesByEmail, saveLicense } from '../shared/dynamodb'
import { mapToResponse } from '../shared/licenseMapper'
import { createApiKey } from '../shared/openrouter'
import type { LicenseData } from '../shared/types'
import { addDays, createResponse, errorResponse } from '../shared/utils'

export async function handler(event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> {
  if (!config.trial.enabled) {
    return errorResponse(503, 'Trials are currently unavailable')
  }

  console.log('Trial activation request received', { body: event.body })

  try {
    if (!event.body) {
      return errorResponse(400, 'Request body is required')
    }

    const { instanceName, email } = JSON.parse(event.body)

    if (!instanceName || !email) {
      return errorResponse(400, 'instanceName and email are required')
    }

    // Validate email format
    if (!isValidEmail(email)) {
      return errorResponse(400, 'Invalid email address')
    }

    // Check if instance already has any license
    const existingByInstance = await getLicenseByInstanceId(instanceName)
    if (existingByInstance) {
      console.log('Instance already activated', {
        instanceName,
        existingLicense: existingByInstance.licenseKey,
      })
      return createResponse(200, mapToResponse(existingByInstance))
    }

    // Check if email already used a trial
    const existingLicenses = await getLicensesByEmail(email)
    const hadTrial = existingLicenses.some((l) => l.status === 'trial' || l.trial_started_at)

    if (hadTrial) {
      console.log('Trial already used for email', { email })
      return errorResponse(403, 'Trial already used for this email address')
    }

    // Create trial license
    const now = new Date()
    const trialEndsAt = addDays(now, config.trial.duration_days)
    const trialLicenseKey = generateTrialLicenseKey(email)

    const licenseData: LicenseData = {
      licenseKey: trialLicenseKey,
      instanceId: instanceName,
      user_name: 'Trial User',
      user_email: email,
      ai_mode: config.trial.ai_mode,
      product_id: 0,
      variant_id: 0,
      status: 'trial',
      trial_started_at: now.toISOString(),
      trial_ends_at: trialEndsAt.toISOString(),
      activated_at: now.toISOString(),
    }

    // Create OpenRouter API key for trial
    const apiKey = await createApiKey(email, config.trial.credits_usd, trialEndsAt)

    licenseData.ai_details = {
      openrouter_key_id: apiKey.hash,
      token: apiKey.token,
      limit: apiKey.limit,
      limit_remaining: apiKey.limit_remaining,
      expires_at: apiKey.expires_at || trialEndsAt.toISOString(),
    }

    await saveLicense(licenseData)

    console.log('Trial activated successfully', { email, instanceName })

    return createResponse(200, mapToResponse(licenseData))
  } catch (error: any) {
    console.error('Trial activation error', error)
    return errorResponse(500, 'Internal server error', error.message)
  }
}

function isValidEmail(email: string): boolean {
  const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/
  return emailRegex.test(email)
}

function generateTrialLicenseKey(email: string): string {
  const emailHash = crypto.createHash('sha256').update(email.toLowerCase()).digest('hex').slice(0, 12)
  const rand = crypto.randomBytes(6).toString('hex')
  const timestamp = Date.now().toString(36)

  return `trial-${emailHash}-${rand}-${timestamp}`
}
