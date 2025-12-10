import { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import {
  getLicenseByKey,
  getLicenseByInstanceId,
  getLicensesByEmail,
  saveLicense,
} from '../shared/dynamodb';
import { activateLicense } from '../shared/lemonsqueezy';
import { createApiKey } from '../shared/openrouter';
import { loadProductConfig, getVariantConfig } from '../shared/config';
import { createResponse, errorResponse, addDays, addMonths } from '../shared/utils';
import { LicenseData, ActivationResponse } from '../shared/types';

export async function handler(event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> {
  console.log('Activate request received', { body: event.body });

  try {
    if (!event.body) {
      return errorResponse(400, 'Request body is required');
    }

    const { instanceName, licenseKey } = JSON.parse(event.body);

    if (!instanceName || !licenseKey) {
      return errorResponse(400, 'instanceName and licenseKey are required');
    }

    const existingByInstance = await getLicenseByInstanceId(instanceName);
    if (existingByInstance) {
      console.log('Instance already activated', { instanceName, existingLicense: existingByInstance.licenseKey });
      return createResponse(200, mapToResponse(existingByInstance));
    }

    const existingByKey = await getLicenseByKey(licenseKey);
    if (existingByKey) {
      console.log('License key already activated', { licenseKey });
      return errorResponse(409, 'License key already activated for a different instance');
    }

    let lemonData;
    try {
      lemonData = await activateLicense(licenseKey, instanceName);
    } catch (error: any) {
      console.error('LemonSqueezy activation failed', error);

      if (error.message.includes('404') || error.message.includes('invalid')) {
        return await handleTrialActivation(instanceName, licenseKey);
      }

      return errorResponse(400, 'License activation failed', error.message);
    }

    const { license, instance } = lemonData;
    const variantConfig = getVariantConfig(license.attributes.product_id, license.attributes.variant_id);

    if (!variantConfig) {
      return errorResponse(400, 'Unknown product or variant');
    }

    const isActive = license.attributes.status === 'active' && !license.attributes.disabled;
    const expiresAt = license.attributes.expires_at;

    const licenseData: LicenseData = {
      licenseKey,
      instanceId: instance.attributes.identifier,
      user_name: license.attributes.user_name,
      user_email: license.attributes.user_email,
      ai_mode: variantConfig.product.ai_mode,
      product_id: license.attributes.product_id,
      variant_id: license.attributes.variant_id,
      status: isActive ? 'active' : 'inactive',
      activated_at: new Date().toISOString(),
      expires_at: expiresAt || undefined,
      lemon_license: license,
    };

    if (isActive && variantConfig.product.ai_mode === 'saas' && variantConfig.variant.credits_usd) {
      const credits = variantConfig.variant.credits_usd;
      const keyExpiresAt = calculateKeyExpiration(expiresAt, variantConfig.variant.duration);

      const apiKey = await createApiKey(
        license.attributes.user_email,
        credits,
        keyExpiresAt
      );

      licenseData.ai_details = {
        openrouter_key_id: apiKey.hash,
        token: apiKey.hash,
        limit: apiKey.limit,
        limit_remaining: apiKey.limit_remaining,
        expires_at: apiKey.expires_at || keyExpiresAt.toISOString(),
      };
    }

    await saveLicense(licenseData);

    console.log('License activated successfully', { licenseKey, instanceId: licenseData.instanceId });

    return createResponse(200, mapToResponse(licenseData));
  } catch (error: any) {
    console.error('Activation error', error);
    return errorResponse(500, 'Internal server error', error.message);
  }
}

async function handleTrialActivation(instanceName: string, licenseKey: string): Promise<APIGatewayProxyResult> {
  const email = extractEmailFromInput(instanceName, licenseKey);

  if (!email) {
    return errorResponse(400, 'Unable to determine email for trial activation');
  }

  const existingLicenses = await getLicensesByEmail(email);
  const hadTrial = existingLicenses.some(l => l.status === 'trial' || l.trial_started_at);

  if (hadTrial) {
    return errorResponse(403, 'Trial already used for this email address');
  }

  const config = loadProductConfig();
  const trialEndsAt = addDays(new Date(), config.trial.duration_days);

  const licenseData: LicenseData = {
    licenseKey,
    instanceId: instanceName,
    user_name: 'Trial User',
    user_email: email,
    ai_mode: config.trial.ai_mode,
    product_id: 0,
    variant_id: 0,
    status: 'trial',
    trial_started_at: new Date().toISOString(),
    trial_ends_at: trialEndsAt.toISOString(),
    activated_at: new Date().toISOString(),
  };

  const apiKey = await createApiKey(email, config.trial.credits_usd, trialEndsAt);

  licenseData.ai_details = {
    openrouter_key_id: apiKey.hash,
    token: apiKey.hash,
    limit: apiKey.limit,
    limit_remaining: apiKey.limit_remaining,
    expires_at: apiKey.expires_at || trialEndsAt.toISOString(),
  };

  await saveLicense(licenseData);

  console.log('Trial activated successfully', { email, instanceName });

  return createResponse(200, mapToResponse(licenseData));
}

function calculateKeyExpiration(licenseExpiresAt: string | null, duration: string): Date {
  if (licenseExpiresAt) {
    return new Date(licenseExpiresAt);
  }

  return addMonths(new Date(), 1);
}

function extractEmailFromInput(instanceName: string, licenseKey: string): string | null {
  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
  const match = instanceName.match(emailRegex) || licenseKey.match(emailRegex);
  return match ? match[0] : null;
}

function mapToResponse(license: LicenseData): ActivationResponse {
  return {
    instanceId: license.instanceId,
    licenseKey: license.licenseKey,
    user_name: license.user_name,
    user_email: license.user_email,
    ai_mode: license.ai_mode,
    ai_details: license.ai_details
      ? {
        token: license.ai_details.token,
        limit: license.ai_details.limit,
        limit_remaining: license.ai_details.limit_remaining,
        expires_at: license.ai_details.expires_at,
      }
      : undefined,
  };
}
