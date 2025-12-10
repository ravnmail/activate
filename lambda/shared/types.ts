export interface ProductConfig {
  store_id: number;
  trial: {
    credits_usd: number;
    duration_days: number;
    ai_mode: 'byok' | 'saas';
  };
  products: {
    [productKey: string]: {
      product_id: number;
      ai_mode: 'byok' | 'saas';
      variants: {
        [variantKey: string]: {
          variant_id: number;
          credits_usd?: number;
          seats?: number;
          duration: 'monthly' | 'yearly' | 'lifetime';
        };
      };
    };
  };
}

export interface LicenseData {
  licenseKey: string;
  instanceId: string;
  user_name: string;
  user_email: string;
  ai_mode: 'byok' | 'saas';
  product_id: number;
  variant_id: number;
  status: 'active' | 'inactive' | 'trial';
  trial_started_at?: string;
  trial_ends_at?: string;
  activated_at: string;
  expires_at?: string;
  renews_at?: string;
  ends_at?: string;
  ai_details?: {
    openrouter_key_id?: string;
    token: string;
    limit: number;
    limit_remaining: number;
    expires_at: string;
  };
  lemon_license?: any;
}

export interface ActivationResponse {
  instanceId: string;
  licenseKey: string;
  user_name: string;
  user_email: string;
  ai_mode: 'byok' | 'saas';
  ai_details?: {
    token: string;
    limit: number;
    limit_remaining: number;
    expires_at: string;
  };
}

export interface LemonSqueezyLicense {
  id: string;
  type: 'licenses';
  attributes: {
    store_id: number;
    customer_id: number;
    order_id: number;
    order_item_id: number;
    product_id: number;
    product_name: string;
    variant_id: number;
    variant_name: string;
    user_name: string;
    user_email: string;
    key: string;
    key_short: string;
    activation_limit: number;
    instances_count: number;
    disabled: boolean;
    status: string;
    status_formatted: string;
    expires_at: string | null;
    created_at: string;
    updated_at: string;
  };
  relationships?: {
    store: any;
    customer: any;
    order: any;
    'order-item': any;
    product: any;
    variant: any;
    'license-activation': any;
  };
}

export interface LemonSqueezyLicenseInstance {
  id: string;
  type: 'license-instances';
  attributes: {
    license_key_id: number;
    identifier: string;
    name: string;
    created_at: string;
    updated_at: string;
  };
}

export interface OpenRouterKey {
  hash: string;
  name: string;
  limit: number;
  limit_remaining: number;
  expires_at: string | null;
  is_free_tier: boolean;
  rate_limit: {
    requests: number;
    interval: string;
  };
}
