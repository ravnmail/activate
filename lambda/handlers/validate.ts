import { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import {
  getLicenseByKey,
  saveLicense,
} from '../shared/dynamodb';
import { validateLicense as validateLemonLicense } from '../shared/lemonsqueezy';
import { createApiKey, getApiKey } from '../shared/openrouter';
import { getVariantConfig } from '../shared/config';
import { createResponse, errorResponse, addMonths, isExpired } from '../shared/utils';
import { LicenseData, ActivationResponse } from '../shared/types';

export async function handler(event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> {
  console.log('Validate request received', { body: event.body });

  try {
    if (!event.body) {
      return errorResponse(400, 'Request body is required');
    }

    const { licenseKey } = JSON.parse(event.body);

    if (!licenseKey) {
      return errorResponse(400, 'licenseKey is required');
    }

    // Get license from database
    const existingLicense = await getLicenseByKey(licenseKey);
    if (!existingLicense) {
      return errorResponse(404, 'License not found. Please activate first.');
    }

    // Handle trial licenses
    if (existingLicense.status === 'trial') {
      return handleTrialValidation(existingLicense);
    }

    // Validate with LemonSqueezy
    let lemonLicense;
    try {
      lemonLicense = await validateLemonLicense(licenseKey);
    } catch (error: any) {
      console.error('LemonSqueezy validation failed', error);
      return errorResponse(400, 'License validation failed', error.message);
    }

    const variantConfig = getVariantConfig(lemonLicense.attributes.product_id, lemonLicense.attributes.variant_id);

    if (!variantConfig) {
      return errorResponse(400, 'Unknown product or variant');
    }

    // Update license status
    const isActive = lemonLicense.attributes.status === 'active' && !lemonLicense.attributes.disabled;
    const expiresAt = lemonLicense.attributes.expires_at;

    existingLicense.status = isActive ? 'active' : 'inactive';
    existingLicense.expires_at = expiresAt || undefined;
    existingLicense.user_name = lemonLicense.attributes.user_name;
    existingLicense.user_email = lemonLicense.attributes.user_email;
    existingLicense.lemon_license = lemonLicense;

    // Handle AI features for SAAS mode
    if (isActive && variantConfig.product.ai_mode === 'saas' && variantConfig.variant.credits_usd) {
      const credits = variantConfig.variant.credits_usd;
      const keyExpiresAt = calculateKeyExpiration(expiresAt, variantConfig.variant.duration);

      // Check if we need to create a new OpenRouter key
      if (existingLicense.ai_details?.openrouter_key_id) {
        // Check if existing key has expired
        try {
          const existingKey = await getApiKey(existingLicense.ai_details.openrouter_key_id);
          const now = new Date();
          const keyExpiresDate = new Date(existingKey.expires_at || keyExpiresAt);

          // Only create new key if existing key has ALREADY expired
          if (keyExpiresDate < now) {
            console.log('OpenRouter API key expired, creating new one', {
              licenseKey,
              expiredAt: keyExpiresDate.toISOString()
            });

            const newKey = await createApiKey(
              existingLicense.user_email,
              credits,
              keyExpiresAt
            );

            existingLicense.ai_details = {
              openrouter_key_id: newKey.hash,
              token: newKey.hash,
              limit: newKey.limit,
              limit_remaining: newKey.limit_remaining,
              expires_at: newKey.expires_at || keyExpiresAt.toISOString(),
            };
          } else {
            // Key is still valid, just update the details from OpenRouter
            existingLicense.ai_details = {
              openrouter_key_id: existingKey.hash,
              token: existingKey.hash,
              limit: existingKey.limit,
              limit_remaining: existingKey.limit_remaining,
              expires_at: existingKey.expires_at || keyExpiresAt.toISOString(),
            };
          }
        } catch (error) {
          console.error('Failed to get existing key, creating new one', error);
          // Create new key if old one doesn't exist or API call failed
          const newKey = await createApiKey(
            existingLicense.user_email,
            credits,
            keyExpiresAt
          );

          existingLicense.ai_details = {
            openrouter_key_id: newKey.hash,
            token: newKey.hash,
            limit: newKey.limit,
            limit_remaining: newKey.limit_remaining,
            expires_at: newKey.expires_at || keyExpiresAt.toISOString(),
          };
        }
      } else {
        // No existing key, create new one (this shouldn't happen if activate worked correctly)
        console.log('No existing OpenRouter key found, creating one', { licenseKey });
        const newKey = await createApiKey(
          existingLicense.user_email,
          credits,
          keyExpiresAt
        );

        existingLicense.ai_details = {
          openrouter_key_id: newKey.hash,
          token: newKey.hash,
          limit: newKey.limit,
          limit_remaining: newKey.limit_remaining,
          expires_at: newKey.expires_at || keyExpiresAt.toISOString(),
        };
      }
    } else if (!isActive) {
      // Clear AI details if license is not active
      existingLicense.ai_details = undefined;
    }

    // Save updated license
    await saveLicense(existingLicense);

    console.log('License validated successfully', { licenseKey, status: existingLicense.status });

    return createResponse(200, mapToResponse(existingLicense));
  } catch (error: any) {
    console.error('Validation error', error);
    return errorResponse(500, 'Internal server error', error.message);
  }
}

async function handleTrialValidation(license: LicenseData): Promise<APIGatewayProxyResult> {
  // Check if trial has expired
  if (isExpired(license.trial_ends_at)) {
    license.status = 'inactive';
    license.ai_details = undefined;
    await saveLicense(license);

    return errorResponse(403, 'Trial period has expired');
  }

  // Trial is still valid
  return createResponse(200, mapToResponse(license));
}

function calculateKeyExpiration(licenseExpiresAt: string | null, duration: string): Date {
  if (licenseExpiresAt) {
    return new Date(licenseExpiresAt);
  }

  // For lifetime licenses or yearly, set expiration 1 month from now
  return addMonths(new Date(), 1);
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
